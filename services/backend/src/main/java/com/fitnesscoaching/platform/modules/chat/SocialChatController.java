package com.fitnesscoaching.platform.modules.chat;
import org.springframework.web.bind.annotation.*;import org.springframework.http.ResponseEntity;import org.springframework.security.core.annotation.AuthenticationPrincipal;import org.springframework.security.oauth2.jwt.Jwt;
import com.fitnesscoaching.platform.common.exception.ErrorResponse;import com.fitnesscoaching.platform.common.web.RequestIdHolder;import java.util.*;import java.time.Instant;
@RestController @RequestMapping("/api/v1/social-chat")
public class SocialChatController {
 private final com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingQrUseCase qr;
 private final SocialChatService service;

 public SocialChatController(SocialChatService service,
     com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingQrUseCase qr) {
  this.service = service;
  this.qr = qr;
 }
 private UUID actor(Jwt jwt){return UUID.fromString(jwt.getSubject());}
 @GetMapping("/friends/{peer}")
 public Object profile(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID peer) {
  return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore()).body(service.profile(actor(jwt),peer));
 }

 @PostMapping("/qr/identify")
 public Object identify(@AuthenticationPrincipal Jwt jwt,@RequestBody SocialChatService.Resolve input) {
  UUID viewer = actor(jwt);
  String code = input.raw();
  UUID target = code != null && code.matches("[A-Za-z0-9_-]{32}")
    ? qr.identify(viewer, code) : service.resolve(viewer, input).id();
  return service.identify(viewer,target);
 }
 @GetMapping("/people") public Object people(@AuthenticationPrincipal Jwt jwt,@RequestParam String query){return service.search(actor(jwt),query);}
 @GetMapping("/connections") public Object connections(@AuthenticationPrincipal Jwt jwt){return service.connections(actor(jwt));}
 @PostMapping("/connections") public Object request(@AuthenticationPrincipal Jwt jwt,@RequestBody SocialChatService.Contact body){return service.request(actor(jwt),body);}
 @PostMapping("/connections/{id}/decision") public Object decide(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id,@RequestBody SocialChatService.Decision body){return service.decide(actor(jwt),id,body);}
 @PostMapping("/qr") public Object qr(@AuthenticationPrincipal Jwt jwt){return service.qr(actor(jwt));}
 @PostMapping("/qr/resolve") public Object resolve(@AuthenticationPrincipal Jwt jwt,@RequestBody SocialChatService.Resolve body){return service.resolve(actor(jwt),body);}
 @GetMapping("/threads") public Object threads(@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="0") int page,@RequestParam(required=false) String cursor){return service.threads(actor(jwt),page,cursor);}
 @PostMapping("/threads/direct") public Object open(@AuthenticationPrincipal Jwt jwt,@RequestBody SocialChatService.Open body){return service.open(actor(jwt),body);}
 @PostMapping("/threads/group") public Object group(@AuthenticationPrincipal Jwt jwt,@RequestBody SocialChatService.Group body){return service.group(actor(jwt),body);}
 @GetMapping("/threads/{id}") public Object thread(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id){return service.thread(actor(jwt),id);}
 @GetMapping("/threads/{id}/messages") public Object messages(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id,@RequestParam(defaultValue="0") int page,@RequestParam(required=false) String cursor){return service.messages(actor(jwt),id,page,cursor);}
 @PostMapping("/threads/{id}/messages") public Object send(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id,@RequestBody SocialChatService.Send body){return service.send(actor(jwt),id,body);}
 @PostMapping("/threads/{id}/read") public Object read(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id){return service.read(actor(jwt),id);}
 @PostMapping("/threads/{id}/leave") public Object leave(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id,@RequestBody(required=false) SocialChatService.Leave body){return service.leave(actor(jwt),id,body);}
 @ExceptionHandler(SocialChatService.Failure.class) public ResponseEntity<ErrorResponse> failure(SocialChatService.Failure f){return ResponseEntity.status(f.status).body(ErrorResponse.of(f.code,f.code,Instant.now(),RequestIdHolder.get()));}
}
