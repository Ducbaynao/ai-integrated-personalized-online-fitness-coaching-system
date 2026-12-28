package com.fitnesscoaching.platform.modules.workout.adapter.in.web;
import com.fitnesscoaching.platform.common.exception.ErrorResponse;
import com.fitnesscoaching.platform.common.web.RequestIdHolder;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure;
import java.time.Instant;

@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(assignableTypes = {MonthlyPlannerController.class, WorkoutCheckinController.class})
public class MonthlyPlannerErrorAdvice {
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ErrorResponse> malformedPayload(HttpMessageNotReadableException error) {
        return ResponseEntity.badRequest().body(ErrorResponse.of("MONTHLY_PLANNER_400",
                "Dữ liệu giáo án không đúng định dạng. Vui lòng tải lại ứng dụng và thử lại.", Instant.now(), RequestIdHolder.get()));
    }
    @ExceptionHandler(WorkoutScheduleFailure.class)
    public ResponseEntity<ErrorResponse> schedule(WorkoutScheduleFailure error) {
        return ResponseEntity.status(error.status()).body(ErrorResponse.of(error.code(),
                "Một buổi tập đã thay đổi hoặc đang được thực hiện. Lịch tháng được giữ nguyên; hãy tải lại trước khi áp dụng.", Instant.now(), RequestIdHolder.get()));
    }
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<ErrorResponse> handle(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(ErrorResponse.of(
                "MONTHLY_PLANNER_" + error.getStatusCode().value(), error.getReason(), Instant.now(), RequestIdHolder.get()));
    }
}
