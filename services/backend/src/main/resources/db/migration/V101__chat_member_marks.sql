-- NULL distinguishes a device import from an explicit opt-out.
ALTER TABLE fitness.conversation_members ADD COLUMN is_pinned boolean, ADD COLUMN needs_reply boolean;
CREATE INDEX chat_marked_by_user ON fitness.conversation_members(user_id)
    WHERE left_at IS NULL AND (is_pinned OR needs_reply);

-- Only convert the exact legacy suffix when it points to a prior message in this thread.
WITH legacy AS (
    SELECT id, conversation_id, substring(body FROM chr(10) || '↪ #([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$')::uuid AS parent
    FROM fitness.messages
    WHERE message_type='TEXT' AND reply_to_message_id IS NULL AND length(body)>40
      AND left(right(body,40),4)=chr(10)||'↪ #'
)
UPDATE fitness.messages m SET reply_to_message_id=p.id, body=left(m.body,-40)
FROM legacy l JOIN fitness.messages p ON p.id=l.parent AND p.conversation_id=l.conversation_id
WHERE m.id=l.id AND p.id<>m.id AND p.sent_at<=m.sent_at;
