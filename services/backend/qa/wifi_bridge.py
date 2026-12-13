"""Local Expo Go bridge. Only the phone approved at the desktop can reach QA."""
import asyncio
import contextlib
import ipaddress
import queue
import threading


class Bridge:
    def __init__(self, cidr, offset=0):
        interface = ipaddress.IPv4Interface(cidr)
        if not any(interface.network.subnet_of(ipaddress.ip_network(n))
                   for n in ("192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12")):
            raise ValueError("Use a trusted private Wi-Fi network")
        self.network = interface.network
        self.host = str(interface.ip)
        self.metro = 18091 + offset
        self.api = 18080 + offset
        self.phone = None
        self.pending = queue.Queue(maxsize=1)
        self.waiting = {}

    async def authorize(self, peer, port):
        if ipaddress.IPv4Address(peer) not in self.network or peer == self.host:
            return False
        if self.phone or port != self.metro:
            return peer == self.phone
        if peer not in self.waiting:
            if self.waiting:
                return False
            self.waiting[peer] = asyncio.Event()
            self.pending.put_nowait(peer)
        event = self.waiting[peer]
        await event.wait()
        return peer == self.phone

    def decide(self, peer, allowed):
        def finish():
            if allowed:
                self.phone = peer
            self.waiting.pop(peer).set()
        self.loop.call_soon_threadsafe(finish)

    async def handle(self, reader, writer):
        port = writer.get_extra_info("sockname")[1]
        peer = writer.get_extra_info("peername")[0]
        upstream = None
        tasks = []
        try:
            if not await self.authorize(peer, port):
                return
            remote, upstream = await asyncio.open_connection("127.0.0.1", port)

            async def pipe(src, dst):
                while data := await src.read(65536):
                    dst.write(data)
                    await dst.drain()

            tasks = [asyncio.create_task(pipe(reader, upstream)),
                     asyncio.create_task(pipe(remote, writer))]
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        except OSError:
            pass
        finally:
            for task in tasks:
                task.cancel()
            writer.close()
            if upstream:
                upstream.close()
            await asyncio.gather(*tasks, return_exceptions=True)

    async def serve(self, ready):
        self.loop = asyncio.get_running_loop()
        self.stop = asyncio.Event()
        async with contextlib.AsyncExitStack() as stack:
            for port in (self.metro, self.api):
                server = await asyncio.start_server(self.handle, self.host, port)
                await stack.enter_async_context(server)
            ready.put(None)
            await self.stop.wait()

    @contextlib.contextmanager
    def running(self):
        ready = queue.Queue()

        def start():
            try:
                asyncio.run(self.serve(ready))
            except Exception as exc:
                ready.put(exc)

        thread = threading.Thread(target=start, daemon=True)
        thread.start()
        error = ready.get(timeout=10)
        if error:
            raise error
        try:
            yield self
        finally:
            self.loop.call_soon_threadsafe(self.stop.set)
            thread.join(timeout=5)
