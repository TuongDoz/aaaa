package vn.ptqd.project;

import java.util.Map;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

class ApiFailure extends RuntimeException {
    final int status;
    final String code;
    ApiFailure(int status, String code) { super(code); this.status = status; this.code = code; }
    static void require(boolean condition, int status, String code) {
        if (!condition) throw new ApiFailure(status,code);
    }
}

@RestControllerAdvice
class ErrorHandler {
    static Map<String,Object> body(String code, String id) {
        return Map.of("code",code,"message",switch(code) {
            case "OUT_OF_SCOPE" -> "Không tìm thấy đối tượng trong phạm vi.";
            case "VERSION_CONFLICT" -> "Dữ liệu đã thay đổi. Vui lòng tải lại.";
            case "NOT_FOUND" -> "Không tìm thấy đường dẫn yêu cầu.";
            case "METHOD_NOT_ALLOWED" -> "Phương thức không được hỗ trợ.";
            default -> code.startsWith("PENDING_") ? "Nghiệp vụ đang chờ xác nhận." : "Không thể hoàn tất yêu cầu.";
        },"fieldErrors",Map.of(),"requestId",id);
    }
    @ExceptionHandler(ApiFailure.class)
    ResponseEntity<?> handle(ApiFailure error,HttpServletRequest req) {
        return ResponseEntity.status(error.status).body(body(error.code,(String)req.getAttribute("requestId")));
    }
    @ExceptionHandler(NoResourceFoundException.class)
    ResponseEntity<?> notFound(HttpServletRequest req) { return handle(new ApiFailure(404,"NOT_FOUND"),req); }
    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    ResponseEntity<?> methodNotAllowed(HttpServletRequest req) { return handle(new ApiFailure(405,"METHOD_NOT_ALLOWED"),req); }
    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<?> conflict(HttpServletRequest req) { return handle(new ApiFailure(409,"DATA_CONFLICT"),req); }
    @ExceptionHandler({MethodArgumentNotValidException.class,MethodArgumentTypeMismatchException.class,HttpMessageNotReadableException.class,ServletRequestBindingException.class})
    ResponseEntity<?> invalid(HttpServletRequest req) { return handle(new ApiFailure(400,"INVALID_REQUEST"),req); }
}
