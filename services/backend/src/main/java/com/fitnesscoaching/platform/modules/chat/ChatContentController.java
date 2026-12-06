package com.fitnesscoaching.platform.modules.chat;

import java.io.IOException;
import java.util.UUID;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/chat-content/{channel}/{thread}")
class ChatContentController {
    private final ChatContentService content;
    ChatContentController(ChatContentService content){this.content=content;}
    private UUID actor(Jwt jwt){return UUID.fromString(jwt.getSubject());}
    @PostMapping(value="/media",consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    ChatContentService.Sent media(@AuthenticationPrincipal Jwt jwt,@PathVariable ChatContentService.Channel channel,@PathVariable UUID thread,
            @RequestParam UUID commandKey,@RequestPart MultipartFile file,
            @RequestParam(required=false) String caption) throws IOException {
        if(file.getSize()>ChatAttachmentPolicy.MAX_BYTES) throw new ChatFailure("CHAT_ATTACHMENT_SIZE_INVALID",400);
        return content.media(actor(jwt),channel,thread,commandKey,file.getBytes(),file.getContentType(),caption);
    }
    @PostMapping("/preview")
    ChatSnapshotSource.Preview preview(@AuthenticationPrincipal Jwt jwt,@PathVariable ChatContentService.Channel channel,@PathVariable UUID thread,@RequestBody ChatSnapshotSource.Selection selection){
        return content.preview(actor(jwt),channel,thread,selection);
    }
    @PostMapping("/shares")
    @ResponseStatus(HttpStatus.CREATED)
    ChatContentService.Sent share(@AuthenticationPrincipal Jwt jwt,@PathVariable ChatContentService.Channel channel,@PathVariable UUID thread,@RequestBody ChatContentService.Share request){
        return content.share(actor(jwt),channel,thread,request);
    }
    @GetMapping("/items")
    ResponseEntity<ChatContentService.ContentPage> items(@AuthenticationPrincipal Jwt jwt,@PathVariable ChatContentService.Channel channel,@PathVariable UUID thread,
            @RequestParam String kind,@RequestParam(required=false) String cursor){
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(content.items(actor(jwt),channel,thread,kind,cursor));
    }
    @GetMapping("/{id}")
    ResponseEntity<ChatContentService.Detail> detail(@AuthenticationPrincipal Jwt jwt,@PathVariable ChatContentService.Channel channel,@PathVariable UUID thread,@PathVariable UUID id){
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(content.detail(actor(jwt),channel,thread,id));
    }
    @GetMapping("/{id}/content")
    ResponseEntity<byte[]> bytes(@AuthenticationPrincipal Jwt jwt,@PathVariable ChatContentService.Channel channel,@PathVariable UUID thread,@PathVariable UUID id){
        var file=content.bytes(actor(jwt),channel,thread,id);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.parseMediaType(file.contentType())).body(file.bytes());
    }
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void revoke(@AuthenticationPrincipal Jwt jwt,@PathVariable ChatContentService.Channel channel,@PathVariable UUID thread,@PathVariable UUID id){
        content.revoke(actor(jwt),channel,thread,id);
    }
}
