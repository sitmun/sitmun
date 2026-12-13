-- Service and layer parameter rows the 1.3.1 upgrade did not keep as plain request rows.
-- Read-only. PostgreSQL 12 and later, Oracle 11g and later. Values are not selected.
-- Run it right after the upgrade: a row an admin adds or edits later can join or leave the list.
SELECT 'service' AS row_kind, p.pse_id AS row_id, s.ser_id AS service_id, s.ser_name AS service_name,
       CAST(NULL AS INTEGER) AS layer_id, s.ser_protocol AS service_type, p.pse_type AS param_type,
       p.pse_name AS param_name,
       CASE WHEN p.pse_use IS NULL AND p.pse_rule IS NULL THEN 'inactive: type not used by this service type'
            WHEN TRANSLATE(p.pse_name, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.:-',
                   'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA') <> RPAD('A', LENGTH(p.pse_name), 'A')
              THEN 'viewer option: name is not an OGC name'
            WHEN UPPER(p.pse_name) IN ('STYLES', 'STYLE') AND p.pse_use IN ('REQUEST', 'BOTH')
              THEN 'override: replaces the layer''s style settings'
            ELSE 'viewer option: was OLPARAM' END AS reason
  FROM stm_par_ser p JOIN stm_service s ON s.ser_id = p.pse_serid
 WHERE (p.pse_use IS NULL AND p.pse_rule IS NULL)
    OR (p.pse_use = 'UI' AND UPPER(TRIM(s.ser_protocol)) IN ('WMS', 'WFS'))
    OR (UPPER(p.pse_name) IN ('STYLES', 'STYLE') AND p.pse_use IN ('REQUEST', 'BOTH'))
UNION ALL
SELECT 'layer', p.gs_id, s.ser_id, s.ser_name, g.geo_id, s.ser_protocol, p.gs_type, p.gs_name,
       CASE WHEN p.gs_use IS NULL AND p.gs_rule IS NULL THEN 'inactive: type not used by this service type'
            WHEN TRANSLATE(p.gs_name, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.:-',
                   'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA') <> RPAD('A', LENGTH(p.gs_name), 'A')
              THEN 'viewer option: name is not an OGC name'
            WHEN UPPER(p.gs_name) IN ('STYLES', 'STYLE') AND p.gs_use IN ('REQUEST', 'BOTH')
              THEN 'override: replaces the layer''s style settings'
            ELSE 'viewer option: was OLPARAM' END
  FROM stm_par_gs p JOIN stm_geoinfo g ON g.geo_id = p.gs_geoid JOIN stm_service s ON s.ser_id = g.geo_serid
 WHERE (p.gs_use IS NULL AND p.gs_rule IS NULL)
    OR (p.gs_use = 'UI' AND UPPER(TRIM(s.ser_protocol)) IN ('WMS', 'WFS'))
    OR (UPPER(p.gs_name) IN ('STYLES', 'STYLE') AND p.gs_use IN ('REQUEST', 'BOTH'))
 ORDER BY 1, 3, 2
