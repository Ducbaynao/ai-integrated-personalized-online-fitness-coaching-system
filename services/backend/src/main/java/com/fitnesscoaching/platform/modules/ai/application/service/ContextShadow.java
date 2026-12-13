package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.util.function.BooleanSupplier;

/** Injected only by a synthetic test host. No business response or command channel. */
public interface ContextShadow {
    record Snapshot(String message,String today,String zone,String domain,String intent,
                    String scope,String waiting,boolean pending,int drafts,Map<String,List<String>> confirmed) {}
    void observe(Snapshot request, BooleanSupplier current);
}
