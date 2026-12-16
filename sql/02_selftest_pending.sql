-- =============================================================================
-- Self-test for the latency-gap ("pending") path.
-- Inserts one synthetic live query row for a real user who has zero-use entitlements,
-- dated 30 minutes ahead so it is always after the newest ACCESS_HISTORY record (on a
-- quiet account that record can be only minutes old). Rebuilds, checks those rows turned
-- pending, then removes the row and rebuilds again. Only touches QUERY_GAP, which the
-- hourly task overwrites anyway.
-- Run: snow sql -c <connection> -f sql/02_selftest_pending.sql
-- =============================================================================
USE SCHEMA SECURITY_AUDIT.ENTITLEMENT_USAGE;

EXECUTE IMMEDIATE $$
DECLARE
  test_user VARCHAR;
  before_pending NUMBER;
  during_pending NUMBER;
  after_pending NUMBER;
  during_active NUMBER;
  r1 VARCHAR;
  r2 VARCHAR;
  result VARCHAR;
BEGIN
  -- A person user with measured zero-use entitlements who is not already gap-active.
  SELECT e.USER_NAME INTO :test_user
  FROM USER_ENTITLEMENT_USAGE e JOIN USERS u ON u.USER_NAME = e.USER_NAME
  WHERE COALESCE(u.USER_TYPE, 'PERSON') <> 'SNOWFLAKE_SERVICE'
    AND e.CONFIDENCE <> 'NONE' AND e.USES_30D = 0 AND NOT COALESCE(e.GAP_ACTIVE, FALSE)
  GROUP BY 1 ORDER BY COUNT(*) DESC LIMIT 1;

  SELECT COUNT_IF(CONFIDENCE <> 'NONE' AND USES_30D = 0 AND COALESCE(GAP_ACTIVE, FALSE)) INTO :before_pending
  FROM USER_ENTITLEMENT_USAGE WHERE USER_NAME = :test_user;

  INSERT INTO QUERY_GAP
    SELECT 'SELFTEST-PENDING', :test_user, 'PUBLIC', NULL, 'SELECT',
           DATEADD(MINUTE, 30, CURRENT_TIMESTAMP()), 'SUCCESS';
  CALL REFRESH_ENTITLEMENT_USAGE() INTO :r1;

  SELECT COUNT_IF(CONFIDENCE <> 'NONE' AND USES_30D = 0 AND COALESCE(GAP_ACTIVE, FALSE)) INTO :during_pending
  FROM USER_ENTITLEMENT_USAGE WHERE USER_NAME = :test_user;
  SELECT COUNT(*) INTO :during_active FROM GAP_ACTIVE_USERS WHERE USER_NAME = :test_user;

  DELETE FROM QUERY_GAP WHERE QUERY_ID = 'SELFTEST-PENDING';
  CALL REFRESH_ENTITLEMENT_USAGE() INTO :r2;

  SELECT COUNT_IF(CONFIDENCE <> 'NONE' AND USES_30D = 0 AND COALESCE(GAP_ACTIVE, FALSE)) INTO :after_pending
  FROM USER_ENTITLEMENT_USAGE WHERE USER_NAME = :test_user;

  IF (STARTSWITH(r1, 'Skipped') OR STARTSWITH(r2, 'Skipped')) THEN
    RETURN 'INCONCLUSIVE: another refresh held the lock (' || r1 || ' / ' || r2 || '). Re-run later.';
  END IF;
  result := IFF(before_pending = 0 AND during_active = 1 AND during_pending > 0 AND after_pending = 0, 'PASS', 'FAIL')
            || ': pending rows before=' || before_pending || ', during=' || during_pending
            || ', after=' || after_pending || ', gap-active during=' || during_active;
  RETURN result;
END;
$$;
