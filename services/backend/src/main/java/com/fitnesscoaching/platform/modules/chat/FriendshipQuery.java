package com.fitnesscoaching.platform.modules.chat;

import java.util.UUID;

/** Only accepted pairs with two live accounts. Hold the pair during a coaching write. */
public interface FriendshipQuery {
    boolean blocked(UUID actor, UUID peer, boolean lock);
    boolean accepted(UUID actor, UUID peer, boolean lock);
}
