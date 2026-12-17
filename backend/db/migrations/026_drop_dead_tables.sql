-- 删除两张零引用的历史表（审查报告 2026-12-15 P1 #8）
--
-- learning_reports：早期设想的「学习报告物化表」，报告接口一直实时聚合、从未写入；
--                   全项目零引用，生产库 0 行。
-- system_settings ：早期设想的「家长系统设置表」，实际配置走 .env / child_settings；
--                   全项目零引用，生产库 0 行。
--
-- 只删表，不删 001_initial.sql 里的历史定义（迁移文件不可改历史）。
-- 2026-12-18 核对生产库两表均 0 行后执行。
DROP TABLE IF EXISTS learning_reports;
DROP TABLE IF EXISTS system_settings;
