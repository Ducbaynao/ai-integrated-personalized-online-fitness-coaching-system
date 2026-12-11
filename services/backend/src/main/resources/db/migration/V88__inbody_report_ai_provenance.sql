-- WF-18: Store non-binary AI extraction/review provenance metadata on confirmed InBody reports.
-- Cleared alongside fields/history during account erasure (InbodyReportErasureService).
ALTER TABLE fitness.inbody_reports
    ADD COLUMN IF NOT EXISTS provenance_json jsonb;
