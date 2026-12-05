"""Process-scoped bounded concurrency and queue limiter for CPU exercise image inference."""

from __future__ import annotations

import asyncio
import threading
from collections import deque
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from dataclasses import dataclass
from typing import Any, TypeVar

from app.core.config import settings

T = TypeVar("T")


class ExerciseImageQueueFullError(RuntimeError):
    """Raised immediately when bounded waiting queue capacity is exhausted."""


class ExerciseImageQueueTimeoutError(TimeoutError):
    """Raised when waiting for an execution slot exceeds the queue timeout."""


class ExerciseImageLimiterClosedError(RuntimeError):
    """Raised when inference is requested after the limiter has been shut down."""


@dataclass(slots=True)
class _Waiter:
    loop: asyncio.AbstractEventLoop
    fut: asyncio.Future[SlotLease]
    active: bool = True
    lease: SlotLease | None = None


class SlotLease:
    """Thread-safe idempotent token representing one occupied worker execution slot."""

    def __init__(self, limiter: ExerciseImageInferenceLimiter) -> None:
        self._limiter = limiter
        self._released = False

    def release(self) -> None:
        """Release the held execution slot at most once."""
        self._limiter._release_lease(self)


class ExerciseImageInferenceLimiter:
    """Bounds active CPU image workers and queued waiters within one process.

    Slots are held until the worker thread executing ``fn(*args)`` actually finishes or raises,
    never on caller timeout or task cancellation. Note: concurrency and queue limits are scoped
    to the current FastAPI/uvicorn worker process; multi-worker deployments scale by worker count.
    """

    def __init__(self, *, max_concurrency: int = 2, max_queue_size: int = 8) -> None:
        self._max_concurrency = max(1, int(max_concurrency))
        self._max_queue_size = max(0, int(max_queue_size))
        self._lock = threading.Lock()
        self._active_workers = 0
        self._max_active_workers = 0
        self._waiters: deque[_Waiter] = deque()
        self._closed = False
        self._executor = ThreadPoolExecutor(
            max_workers=self._max_concurrency,
            thread_name_prefix="exercise-img-cpu",
        )

    @property
    def max_concurrency(self) -> int:
        return self._max_concurrency

    @property
    def max_queue_size(self) -> int:
        return self._max_queue_size

    @property
    def active_workers(self) -> int:
        with self._lock:
            return self._active_workers

    @property
    def max_active_workers(self) -> int:
        with self._lock:
            return self._max_active_workers

    @property
    def waiting_count(self) -> int:
        with self._lock:
            return len(self._waiters)

    @property
    def closed(self) -> bool:
        with self._lock:
            return self._closed

    def _release_lease(self, lease: SlotLease) -> None:
        with self._lock:
            if lease._released:
                return
            lease._released = True
            self._release_slot_locked()

    def _release_slot_locked(self) -> None:
        while self._waiters:
            waiter = self._waiters.popleft()
            if not waiter.active or waiter.loop.is_closed():
                continue
            next_lease = SlotLease(self)
            waiter.lease = next_lease
            try:
                waiter.loop.call_soon_threadsafe(self._deliver_waiter, waiter, next_lease)
                return
            except RuntimeError:
                waiter.active = False
                waiter.lease = None
                next_lease._released = True
                continue
        self._active_workers = max(0, self._active_workers - 1)

    def _deliver_waiter(self, waiter: _Waiter, lease: SlotLease) -> None:
        should_release = False
        with self._lock:
            if waiter.active and not waiter.fut.done():
                waiter.active = False
                waiter.fut.set_result(lease)
            else:
                should_release = True
        if should_release:
            lease.release()

    @staticmethod
    def _fail_waiter_closed(waiter: _Waiter) -> None:
        if not waiter.fut.done():
            waiter.fut.set_exception(
                ExerciseImageLimiterClosedError("Exercise image inference limiter is shut down.")
            )

    @staticmethod
    def _resolve_result(
        result_fut: asyncio.Future[Any],
        value: Any,
        err: BaseException | None,
    ) -> None:
        if result_fut.done():
            return
        if err is not None:
            result_fut.set_exception(err)
        else:
            result_fut.set_result(value)

    async def _acquire_slot(self, *, queue_timeout: float) -> SlotLease:
        loop = asyncio.get_running_loop()
        waiter: _Waiter | None = None
        with self._lock:
            if self._closed:
                raise ExerciseImageLimiterClosedError(
                    "Exercise image inference limiter is shut down."
                )
            if self._active_workers < self._max_concurrency and not self._waiters:
                self._active_workers += 1
                self._max_active_workers = max(self._max_active_workers, self._active_workers)
                return SlotLease(self)
            if len(self._waiters) >= self._max_queue_size:
                raise ExerciseImageQueueFullError("Exercise image inference queue is full.")
            fut: asyncio.Future[SlotLease] = loop.create_future()
            waiter = _Waiter(loop=loop, fut=fut)
            self._waiters.append(waiter)

        try:
            return await asyncio.wait_for(waiter.fut, timeout=max(0.01, float(queue_timeout)))
        except TimeoutError as exc:
            self._abort_waiter(waiter)
            raise ExerciseImageQueueTimeoutError(
                "Timed out waiting for an exercise image execution slot."
            ) from exc
        except BaseException:
            self._abort_waiter(waiter)
            raise

    def _abort_waiter(self, waiter: _Waiter) -> None:
        lease_to_release: SlotLease | None = None
        with self._lock:
            waiter.active = False
            with suppress(ValueError):
                self._waiters.remove(waiter)
            lease_to_release = waiter.lease
        if lease_to_release is not None:
            lease_to_release.release()

    async def run(
        self,
        fn: Callable[..., T],
        *args: Any,
        queue_timeout: float,
        inference_timeout: float,
    ) -> T:
        """Execute ``fn(*args)`` on a bounded worker slot.

        The caller returns cleanly on ``queue_timeout``, ``inference_timeout``, or task
        cancellation, while the underlying worker retains its slot until ``fn(*args)`` finishes.
        """
        lease = await self._acquire_slot(queue_timeout=queue_timeout)
        loop = asyncio.get_running_loop()
        result_fut: asyncio.Future[T] = loop.create_future()

        def _worker() -> None:
            value: Any = None
            err: BaseException | None = None
            try:
                value = fn(*args)
            except BaseException as exc:  # noqa: BLE001 - marshal worker failure across threads
                err = exc
            finally:
                lease.release()
            if not loop.is_closed():
                with suppress(RuntimeError):
                    loop.call_soon_threadsafe(self._resolve_result, result_fut, value, err)

        try:
            with self._lock:
                if self._closed:
                    raise ExerciseImageLimiterClosedError(
                        "Exercise image inference limiter is shut down."
                    )
                self._executor.submit(_worker)
        except RuntimeError as exc:
            lease.release()
            if isinstance(exc, ExerciseImageLimiterClosedError):
                raise
            raise ExerciseImageLimiterClosedError(
                "Exercise image inference executor is shut down."
            ) from exc
        except BaseException:
            lease.release()
            raise

        return await asyncio.wait_for(result_fut, timeout=max(0.01, float(inference_timeout)))

    def shutdown(self, *, wait: bool = False) -> None:
        """Reject pending waiters and shut down the bounded thread pool."""
        waiters_to_fail: list[_Waiter] = []
        with self._lock:
            self._closed = True
            while self._waiters:
                waiter = self._waiters.popleft()
                waiter.active = False
                waiters_to_fail.append(waiter)
        for waiter in waiters_to_fail:
            if not waiter.loop.is_closed():
                with suppress(RuntimeError):
                    waiter.loop.call_soon_threadsafe(self._fail_waiter_closed, waiter)
        self._executor.shutdown(wait=wait, cancel_futures=False)


_shared_limiter_lock = threading.Lock()
_shared_limiter: ExerciseImageInferenceLimiter | None = None


def get_shared_image_limiter() -> ExerciseImageInferenceLimiter:
    """Return the process-wide limiter configured from ``settings``."""
    global _shared_limiter
    max_concurrency = max(1, int(settings.exercise_image_max_concurrency))
    max_queue_size = max(0, int(settings.exercise_image_max_queue_size))
    stale_limiter: ExerciseImageInferenceLimiter | None = None
    with _shared_limiter_lock:
        if _shared_limiter is None or _shared_limiter.closed:
            _shared_limiter = ExerciseImageInferenceLimiter(
                max_concurrency=max_concurrency,
                max_queue_size=max_queue_size,
            )
            return _shared_limiter
        if (
            _shared_limiter.max_concurrency != max_concurrency
            or _shared_limiter.max_queue_size != max_queue_size
        ) and _shared_limiter.active_workers == 0 and _shared_limiter.waiting_count == 0:
            stale_limiter = _shared_limiter
            _shared_limiter = ExerciseImageInferenceLimiter(
                max_concurrency=max_concurrency,
                max_queue_size=max_queue_size,
            )
        current = _shared_limiter
    if stale_limiter is not None:
        stale_limiter.shutdown(wait=False)
    return current


def shutdown_shared_image_limiter(*, wait: bool = False) -> None:
    """Shut down and clear the process-wide exercise image limiter."""
    global _shared_limiter
    with _shared_limiter_lock:
        limiter = _shared_limiter
        _shared_limiter = None
    if limiter is not None:
        limiter.shutdown(wait=wait)
