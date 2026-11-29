DO $$
DECLARE
  tabs text[] := ARRAY['stm_avail_gi', 'stm_fil_gi', 'stm_ggi_gi', 'stm_log', 'stm_par_gi',
                       'stm_par_gs', 'stm_par_sgi', 'stm_sty_gi', 'stm_task', 'stm_tree_nod'];
  cols text[] := ARRAY['agi_giid', 'fgi_giid', 'ggg_giid', 'log_giid', 'pgi_giid',
                       'gs_geoid', 'psg_giid', 'sgi_giid', 'tas_giid', 'tno_giid'];
  idxs text[] := ARRAY['stm_agi_ix_giid', 'stm_fgi_ix_giid', 'stm_ggg_ix_giid', 'stm_log_ix_giid',
                       'stm_pgi_ix_giid', 'stm_gs_ix_geoid', 'stm_psg_ix_giid', 'stm_sgi_ix_giid',
                       'stm_tas_ix_giid', 'stm_tno_ix_giid'];
BEGIN
  FOR i IN 1 .. array_length(tabs, 1) LOOP
    -- Any index that leads with the column serves the foreign key check.
    IF NOT EXISTS (
      SELECT 1 FROM pg_index x
      JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = x.indkey[0]
      WHERE x.indrelid = to_regclass(tabs[i]) AND a.attname = cols[i]
    ) THEN
      EXECUTE format('CREATE INDEX %I ON %I (%I)', idxs[i], tabs[i], cols[i]);
    END IF;
  END LOOP;
END
$$;
