DECLARE
  TYPE names IS TABLE OF VARCHAR2(30);
  tabs names := names('STM_AVAIL_GI', 'STM_FIL_GI', 'STM_GGI_GI', 'STM_LOG', 'STM_PAR_GI',
                      'STM_PAR_GS', 'STM_PAR_SGI', 'STM_STY_GI', 'STM_TASK', 'STM_TREE_NOD');
  cols names := names('AGI_GIID', 'FGI_GIID', 'GGG_GIID', 'LOG_GIID', 'PGI_GIID',
                      'GS_GEOID', 'PSG_GIID', 'SGI_GIID', 'TAS_GIID', 'TNO_GIID');
  idxs names := names('STM_AGI_IX_GIID', 'STM_FGI_IX_GIID', 'STM_GGG_IX_GIID', 'STM_LOG_IX_GIID',
                      'STM_PGI_IX_GIID', 'STM_GS_IX_GEOID', 'STM_PSG_IX_GIID', 'STM_SGI_IX_GIID',
                      'STM_TAS_IX_GIID', 'STM_TNO_IX_GIID');
  present NUMBER;
BEGIN
  FOR i IN 1 .. tabs.COUNT LOOP
    -- Any index that leads with the column already spares the table lock.
    SELECT COUNT(*) INTO present FROM user_ind_columns
    WHERE table_name = tabs(i) AND column_name = cols(i) AND column_position = 1;
    IF present = 0 THEN
      EXECUTE IMMEDIATE 'CREATE INDEX ' || idxs(i) || ' ON ' || tabs(i) || ' (' || cols(i) || ')';
    END IF;
  END LOOP;
END;
