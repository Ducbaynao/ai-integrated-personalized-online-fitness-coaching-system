package com.fitnesscoaching.platform.modules.measurement;
import java.util.UUID;
/** Measurement-owned cleanup of private report transcriptions and command receipts. */
public interface InbodyReportErasure { void minimizeReports(UUID owner); }
