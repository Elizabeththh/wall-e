# WALL-E 数据字典

由空模式执行全部迁移后生成。查询关系顺序与列顺序按模型和实际 DDL 展示。分区仅列父表，索引包含约束自动建立的索引。

[设计说明](README.md) · [全局实体联系图](er.svg)

## 院系 · departments

`departments(id, name)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| id | integer | 否 | IDENTITY |
| name | character varying(50) | 否 | — |

**完整性约束、索引与触发器**

- `CHECK ((TRIM(BOTH FROM name) <> ''::text))`
- `UNIQUE (name)`
- `PRIMARY KEY (id)`
- `CREATE UNIQUE INDEX departments_name_key ON departments USING btree (name)`
- `CREATE UNIQUE INDEX departments_pkey ON departments USING btree (id)`

## 用户 · users

`users(id, account, name, password_hash, admin, department_id)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| id | integer | 否 | IDENTITY |
| account | character varying(32) | 否 | — |
| name | character varying(40) | 否 | — |
| password_hash | text | 否 | — |
| admin | boolean | 否 | false |
| department_id | integer | 否 | — |

**完整性约束、索引与触发器**

- `UNIQUE (account)`
- `FOREIGN KEY (department_id) REFERENCES departments(id)`
- `PRIMARY KEY (id)`
- `CREATE UNIQUE INDEX users_account_key ON users USING btree (account)`
- `CREATE UNIQUE INDEX users_pkey ON users USING btree (id)`
- `CREATE TRIGGER audit_write AFTER INSERT OR DELETE OR UPDATE ON users FOR EACH ROW EXECUTE FUNCTION log_change('id')`

## 会话 · sessions

`sessions(digest, user_id, expires_at)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| digest | text | 否 | — |
| user_id | integer | 否 | — |
| expires_at | timestamp with time zone | 否 | — |

**完整性约束、索引与触发器**

- `PRIMARY KEY (digest)`
- `FOREIGN KEY (user_id) REFERENCES users(id)`
- `CREATE UNIQUE INDEX sessions_pkey ON sessions USING btree (digest)`

## 头像 · user_avatars

`user_avatars(user_id, revision, updated_at, image)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| user_id | integer | 否 | — |
| revision | uuid | 否 | gen_random_uuid() |
| updated_at | timestamp with time zone | 否 | clock_timestamp() |
| image | bytea | 否 | — |

**完整性约束、索引与触发器**

- `CHECK ((((octet_length(image) >= 4) AND (octet_length(image) <= 131072)) AND (SUBSTRING(image FROM 1 FOR 3) = decode('ffd8ff'::text, 'hex'::text)) AND (SUBSTRING(image FROM (octet_length(image) - 1)) = decode('ffd9'::text, 'hex'::text))))`
- `PRIMARY KEY (user_id)`
- `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- `CREATE UNIQUE INDEX user_avatars_pkey ON user_avatars USING btree (user_id)`
- `CREATE TRIGGER avatar_changes AFTER INSERT OR DELETE OR UPDATE ON user_avatars FOR EACH ROW EXECUTE FUNCTION audit_avatar()`

## 仪器组 · equipment

`equipment(id, name, model, room, category, specs, level, state, quantity, specialized)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| id | integer | 否 | IDENTITY |
| name | character varying(60) | 否 | — |
| model | character varying(60) | 否 | — |
| room | character varying(50) | 否 | — |
| category | character varying(30) | 否 | — |
| specs | character varying(500) | 否 | — |
| level | integer | 否 | — |
| state | text | 否 | — |
| quantity | integer | 否 | 1 |
| specialized | boolean | 否 | false |

**完整性约束、索引与触发器**

- `CHECK (((level >= 1) AND (level <= 3)))`
- `CHECK ((TRIM(BOTH FROM name) <> ''::text))`
- `PRIMARY KEY (id)`
- `CHECK (((quantity >= 1) AND (quantity <= 99)))`
- `CHECK ((state = ANY (ARRAY['online'::text, 'maintenance'::text, 'offline'::text])))`
- `CREATE UNIQUE INDEX equipment_pkey ON equipment USING btree (id)`
- `CREATE TRIGGER audit_write AFTER INSERT OR DELETE OR UPDATE ON equipment FOR EACH ROW EXECUTE FUNCTION log_change('id')`
- `CREATE TRIGGER equipment_guard BEFORE UPDATE OF level, state ON equipment FOR EACH ROW EXECUTE FUNCTION guard_equipment()`
- `CREATE TRIGGER protect_schedule BEFORE UPDATE OF specialized, quantity, state ON equipment FOR EACH ROW EXECUTE FUNCTION protect_schedule()`
- `CREATE TRIGGER quantity_guard BEFORE UPDATE OF quantity ON equipment FOR EACH ROW EXECUTE FUNCTION guard_quantity()`

## 院系准入 · equipment_access

`equipment_access(equipment_id, department_id)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| equipment_id | integer | 否 | — |
| department_id | integer | 否 | — |

**完整性约束、索引与触发器**

- `FOREIGN KEY (department_id) REFERENCES departments(id)`
- `FOREIGN KEY (equipment_id) REFERENCES equipment(id)`
- `PRIMARY KEY (equipment_id, department_id)`
- `CREATE UNIQUE INDEX equipment_access_pkey ON equipment_access USING btree (equipment_id, department_id)`
- `CREATE TRIGGER audit_write AFTER INSERT OR DELETE OR UPDATE ON equipment_access FOR EACH ROW EXECUTE FUNCTION log_change('equipment_id')`

## 收藏 · equipment_favorites

`equipment_favorites(user_id, equipment_id, created_at)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| user_id | integer | 否 | — |
| equipment_id | integer | 否 | — |
| created_at | timestamp with time zone | 否 | clock_timestamp() |

**完整性约束、索引与触发器**

- `FOREIGN KEY (equipment_id) REFERENCES equipment(id) ON DELETE CASCADE`
- `PRIMARY KEY (user_id, equipment_id)`
- `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- `CREATE UNIQUE INDEX equipment_favorites_pkey ON equipment_favorites USING btree (user_id, equipment_id)`

## 资质申请 · applications

`applications(id, user_id, level, proof, submitted_at, reviewer, reviewed_at, decision, feedback, valid_until, equipment_id)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| id | integer | 否 | IDENTITY |
| user_id | integer | 否 | — |
| level | integer | 否 | — |
| proof | character varying(300) | 否 | — |
| submitted_at | timestamp with time zone | 否 | now() |
| reviewer | integer | 是 | — |
| reviewed_at | timestamp with time zone | 是 | — |
| decision | text | 是 | — |
| feedback | character varying(200) | 是 | — |
| valid_until | date | 是 | — |
| equipment_id | integer | 是 | — |

**完整性约束、索引与触发器**

- `CHECK ((reviewer <> user_id))`
- `CHECK ((((decision IS NULL) = (reviewer IS NULL)) AND ((decision IS NULL) = (reviewed_at IS NULL)) AND ((NOT (decision IS DISTINCT FROM 'approved'::text)) = (valid_until IS NOT NULL))))`
- `CHECK ((decision = ANY (ARRAY['approved'::text, 'rejected'::text])))`
- `FOREIGN KEY (equipment_id) REFERENCES equipment(id)`
- `CHECK (((level >= 1) AND (level <= 3)))`
- `PRIMARY KEY (id)`
- `FOREIGN KEY (reviewer) REFERENCES users(id)`
- `FOREIGN KEY (user_id) REFERENCES users(id)`
- `CREATE UNIQUE INDEX applications_pkey ON applications USING btree (id)`
- `CREATE INDEX certificates ON applications USING btree (user_id, equipment_id, valid_until) INCLUDE (level) WHERE (decision = 'approved'::text)`
- `CREATE UNIQUE INDEX one_pending ON applications USING btree (user_id, equipment_id) NULLS NOT DISTINCT WHERE (decision IS NULL)`
- `CREATE TRIGGER audit_write AFTER INSERT OR DELETE OR UPDATE ON applications FOR EACH ROW EXECUTE FUNCTION log_change('id')`

## 预约主单 · bookings

`bookings(id, equipment_id, user_id, starts, ends, purpose, state, created_at, unit, quantity, invalid_reason)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| id | integer | 否 | IDENTITY |
| equipment_id | integer | 否 | — |
| user_id | integer | 否 | — |
| starts | timestamp without time zone | 否 | — |
| ends | timestamp without time zone | 否 | — |
| purpose | character varying(200) | 否 | — |
| state | text | 否 | — |
| created_at | timestamp with time zone | 否 | clock_timestamp() |
| unit | integer | 是 | — |
| quantity | integer | 否 | 1 |
| invalid_reason | character varying(200) | 是 | — |

**完整性约束、索引与触发器**

- `CHECK (((starts < ends) AND ((starts)::date = (ends)::date) AND ((starts)::time without time zone >= '08:00:00'::time without time zone) AND ((ends)::time without time zone <= '22:00:00'::time without time zone) AND (date_trunc('hour'::text, starts) = starts) AND (date_trunc('hour'::text, ends) = ends)))`
- `CHECK (((state <> 'confirmed'::text) OR (unit IS NOT NULL)))`
- `FOREIGN KEY (equipment_id) REFERENCES equipment(id)`
- `PRIMARY KEY (id)`
- `CHECK ((TRIM(BOTH FROM purpose) <> ''::text))`
- `CHECK (((quantity >= 1) AND (quantity <= 99)))`
- `CHECK ((state = ANY (ARRAY['confirmed'::text, 'waiting'::text, 'cancelled'::text, 'invalid'::text])))`
- `CHECK (((unit >= 1) AND (unit <= 99)))`
- `FOREIGN KEY (user_id) REFERENCES users(id)`
- `EXCLUDE USING gist (equipment_id WITH =, user_id WITH =, tsrange(starts, ends, '[)'::text) WITH &&) WHERE ((state = ANY (ARRAY['confirmed'::text, 'waiting'::text])))`
- `CREATE UNIQUE INDEX bookings_pkey ON bookings USING btree (id)`
- `CREATE INDEX equipment_day ON bookings USING btree (starts, equipment_id) WHERE (state = 'confirmed'::text)`
- `CREATE INDEX no_self_overlap ON bookings USING gist (equipment_id, user_id, tsrange(starts, ends, '[)'::text)) WHERE (state = ANY (ARRAY['confirmed'::text, 'waiting'::text]))`
- `CREATE INDEX user_history ON bookings USING btree (user_id, id DESC)`
- `CREATE INDEX waiting_order ON bookings USING btree (equipment_id, id) WHERE (state = 'waiting'::text)`
- `CREATE TRIGGER audit_write AFTER INSERT OR DELETE OR UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION log_change('id')`
- `CREATE CONSTRAINT TRIGGER booking_allocation AFTER INSERT OR UPDATE ON bookings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_allocation()`
- `CREATE TRIGGER booking_state_history AFTER INSERT OR UPDATE OF state ON bookings FOR EACH ROW EXECUTE FUNCTION record_booking_state()`
- `CREATE TRIGGER charge_hours AFTER INSERT OR UPDATE OF state, quantity, user_id ON bookings FOR EACH ROW EXECUTE FUNCTION charge_hours()`
- `CREATE TRIGGER enroll_attendance AFTER INSERT OR UPDATE OF state ON bookings FOR EACH ROW EXECUTE FUNCTION enroll_attendance()`
- `CREATE TRIGGER fixed_slot BEFORE UPDATE OF equipment_id, starts, ends ON bookings FOR EACH ROW WHEN ((((old.equipment_id IS DISTINCT FROM new.equipment_id) OR (old.starts IS DISTINCT FROM new.starts)) OR (old.ends IS DISTINCT FROM new.ends))) EXECUTE FUNCTION protect_calendar()`

## 机号分配 · booking_units

`booking_units(booking_id, unit)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| booking_id | integer | 否 | — |
| unit | integer | 否 | — |

**完整性约束、索引与触发器**

- `FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE`
- `PRIMARY KEY (booking_id, unit)`
- `CHECK (((unit >= 1) AND (unit <= 99)))`
- `CREATE UNIQUE INDEX booking_units_pkey ON booking_units USING btree (booking_id, unit)`
- `CREATE TRIGGER prevent_unit_truncate BEFORE TRUNCATE ON booking_units FOR EACH STATEMENT EXECUTE FUNCTION protect_calendar()`
- `CREATE TRIGGER sync_unit AFTER INSERT OR DELETE OR UPDATE ON booking_units FOR EACH ROW EXECUTE FUNCTION sync_calendar()`
- `CREATE CONSTRAINT TRIGGER unit_allocation AFTER INSERT OR DELETE OR UPDATE ON booking_units DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_allocation()`

## 状态事件 · booking_events

`booking_events(id, booking_id, state, recorded_at, baseline)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| id | bigint | 否 | IDENTITY |
| booking_id | integer | 否 | — |
| state | text | 否 | — |
| recorded_at | timestamp with time zone | 否 | clock_timestamp() |
| baseline | boolean | 否 | false |

**完整性约束、索引与触发器**

- `FOREIGN KEY (booking_id) REFERENCES bookings(id)`
- `PRIMARY KEY (id)`
- `CHECK ((state = ANY (ARRAY['waiting'::text, 'confirmed'::text, 'invalid'::text, 'cancelled'::text])))`
- `CREATE INDEX booking_event_order ON booking_events USING btree (booking_id, id)`
- `CREATE UNIQUE INDEX booking_events_pkey ON booking_events USING btree (id)`
- `CREATE TRIGGER protect_events BEFORE INSERT OR DELETE OR UPDATE OR TRUNCATE ON booking_events FOR EACH STATEMENT EXECUTE FUNCTION protect_events()`

## 分机维护 · maintenance_windows

`maintenance_windows(id, equipment_id, unit, starts, ends, reason, created_by)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| id | integer | 否 | IDENTITY |
| equipment_id | integer | 否 | — |
| unit | integer | 否 | — |
| starts | timestamp without time zone | 否 | — |
| ends | timestamp without time zone | 否 | — |
| reason | character varying(200) | 否 | — |
| created_by | integer | 否 | — |

**完整性约束、索引与触发器**

- `CHECK (((starts < ends) AND ((starts)::date = (ends)::date) AND ((starts)::time without time zone >= '08:00:00'::time without time zone) AND ((ends)::time without time zone <= '22:00:00'::time without time zone) AND (date_trunc('hour'::text, starts) = starts) AND (date_trunc('hour'::text, ends) = ends)))`
- `FOREIGN KEY (created_by) REFERENCES users(id)`
- `FOREIGN KEY (equipment_id) REFERENCES equipment(id)`
- `PRIMARY KEY (id)`
- `CHECK ((TRIM(BOTH FROM reason) <> ''::text))`
- `CHECK (((unit >= 1) AND (unit <= 99)))`
- `CREATE UNIQUE INDEX maintenance_windows_pkey ON maintenance_windows USING btree (id)`
- `CREATE TRIGGER audit_write AFTER INSERT OR DELETE OR UPDATE ON maintenance_windows FOR EACH ROW EXECUTE FUNCTION log_change('id')`
- `CREATE TRIGGER check_window BEFORE INSERT OR UPDATE ON maintenance_windows FOR EACH ROW EXECUTE FUNCTION guard_window()`
- `CREATE TRIGGER prevent_window_truncate BEFORE TRUNCATE ON maintenance_windows FOR EACH STATEMENT EXECUTE FUNCTION protect_calendar()`
- `CREATE TRIGGER sync_window AFTER INSERT OR DELETE OR UPDATE ON maintenance_windows FOR EACH ROW EXECUTE FUNCTION sync_calendar()`

## 占用日历 · unit_calendar

`unit_calendar(equipment_id, unit, span)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| equipment_id | integer | 否 | — |
| unit | integer | 否 | — |
| span | tsrange | 否 | — |

**完整性约束、索引与触发器**

- `EXCLUDE USING gist (equipment_id WITH =, unit WITH =, span WITH &&)`
- `FOREIGN KEY (equipment_id) REFERENCES equipment(id)`
- `CHECK ((NOT isempty(span)))`
- `CHECK (((unit >= 1) AND (unit <= 99)))`
- `CREATE INDEX no_calendar_overlap ON unit_calendar USING gist (equipment_id, unit, span)`
- `CREATE TRIGGER derived_only BEFORE INSERT OR DELETE OR UPDATE OR TRUNCATE ON unit_calendar FOR EACH STATEMENT WHEN ((pg_trigger_depth() = 0)) EXECUTE FUNCTION protect_calendar()`

## 签到登记 · attendance

`attendance(booking_id, checked_at)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| booking_id | integer | 否 | — |
| checked_at | timestamp with time zone | 是 | — |

**完整性约束、索引与触发器**

- `FOREIGN KEY (booking_id) REFERENCES bookings(id)`
- `PRIMARY KEY (booking_id)`
- `CREATE UNIQUE INDEX attendance_pkey ON attendance USING btree (booking_id)`
- `CREATE TRIGGER audit_write AFTER UPDATE ON attendance FOR EACH ROW EXECUTE FUNCTION log_change('booking_id')`
- `CREATE TRIGGER guard_attendance BEFORE INSERT OR UPDATE ON attendance FOR EACH ROW EXECUTE FUNCTION guard_attendance()`

## 违规记录 · violations

`violations(id, booking_id, reason, issued_by, issued_at, blocked_until, revoked_by, revoked_at)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| id | integer | 否 | IDENTITY |
| booking_id | integer | 否 | — |
| reason | character varying(200) | 否 | — |
| issued_by | integer | 否 | — |
| issued_at | timestamp with time zone | 否 | now() |
| blocked_until | timestamp with time zone | 否 | — |
| revoked_by | integer | 是 | — |
| revoked_at | timestamp with time zone | 是 | — |

**完整性约束、索引与触发器**

- `FOREIGN KEY (booking_id) REFERENCES bookings(id)`
- `CHECK (((revoked_at IS NULL) = (revoked_by IS NULL)))`
- `FOREIGN KEY (issued_by) REFERENCES users(id)`
- `PRIMARY KEY (id)`
- `CHECK ((TRIM(BOTH FROM reason) <> ''::text))`
- `FOREIGN KEY (revoked_by) REFERENCES users(id)`
- `CREATE UNIQUE INDEX active_case ON violations USING btree (booking_id) WHERE (revoked_at IS NULL)`
- `CREATE UNIQUE INDEX violations_pkey ON violations USING btree (id)`
- `CREATE TRIGGER audit_write AFTER INSERT OR DELETE OR UPDATE ON violations FOR EACH ROW EXECUTE FUNCTION log_change('id')`

## 申请院系快照 · booking_departments

`booking_departments(booking_id, department_id)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| booking_id | integer | 否 | — |
| department_id | integer | 否 | — |

**完整性约束、索引与触发器**

- `FOREIGN KEY (booking_id) REFERENCES bookings(id)`
- `FOREIGN KEY (department_id) REFERENCES departments(id)`
- `PRIMARY KEY (booking_id)`
- `CREATE UNIQUE INDEX booking_departments_pkey ON booking_departments USING btree (booking_id)`
- `CREATE TRIGGER fixed_department BEFORE INSERT OR DELETE OR UPDATE OR TRUNCATE ON booking_departments FOR EACH STATEMENT WHEN ((pg_trigger_depth() = 0)) EXECUTE FUNCTION protect_accounts()`

## 每日配额 · quota_days

`quota_days(equipment_id, department_id, day, hour_limit, used)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| equipment_id | integer | 否 | — |
| department_id | integer | 否 | — |
| day | date | 否 | — |
| hour_limit | integer | 是 | — |
| used | integer | 否 | 0 |

**完整性约束、索引与触发器**

- `FOREIGN KEY (department_id) REFERENCES departments(id)`
- `FOREIGN KEY (equipment_id) REFERENCES equipment(id)`
- `CHECK (((hour_limit >= 0) AND (hour_limit <= 1386)))`
- `PRIMARY KEY (equipment_id, department_id, day)`
- `CHECK ((used >= 0))`
- `CHECK ((used <= hour_limit))`
- `CREATE UNIQUE INDEX quota_days_pkey ON quota_days USING btree (equipment_id, department_id, day)`
- `CREATE TRIGGER protected_balance BEFORE DELETE OR UPDATE OF equipment_id, department_id, day, used OR TRUNCATE ON quota_days FOR EACH STATEMENT WHEN ((pg_trigger_depth() = 0)) EXECUTE FUNCTION protect_accounts()`
- `CREATE TRIGGER quota_audit AFTER INSERT OR UPDATE OF hour_limit ON quota_days FOR EACH ROW EXECUTE FUNCTION audit_quota()`
- `CREATE TRIGGER zero_initial_balance BEFORE INSERT ON quota_days FOR EACH ROW WHEN (((pg_trigger_depth() = 0) AND (new.used <> 0))) EXECUTE FUNCTION protect_accounts()`

## 报表授权 · department_readers

`department_readers(role_name, department_id)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| role_name | name | 否 | — |
| department_id | integer | 否 | — |

**完整性约束、索引与触发器**

- `FOREIGN KEY (department_id) REFERENCES departments(id)`
- `PRIMARY KEY (role_name, department_id)`
- `CREATE UNIQUE INDEX department_readers_pkey ON department_readers USING btree (role_name, department_id)`

## 近期审计 · audit_log

`audit_log(id, happened_at, actor_id, transaction_id, entity, object_id, operation, before_data, after_data)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| id | bigint | 否 | IDENTITY |
| happened_at | timestamp with time zone | 否 | clock_timestamp() |
| actor_id | integer | 是 | — |
| transaction_id | xid8 | 否 | pg_current_xact_id() |
| entity | text | 否 | — |
| object_id | integer | 否 | — |
| operation | text | 否 | — |
| before_data | jsonb | 是 | — |
| after_data | jsonb | 是 | — |

**完整性约束、索引与触发器**

- `FOREIGN KEY (actor_id) REFERENCES users(id)`
- `CHECK ((operation = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text])))`
- `PRIMARY KEY (id)`
- `CREATE UNIQUE INDEX audit_log_pkey ON audit_log USING btree (id)`
- `CREATE INDEX audit_object ON audit_log USING btree (entity, object_id, id DESC)`
- `CREATE INDEX audit_promotions ON audit_log USING btree (transaction_id) WHERE ((entity = 'bookings'::text) AND ((before_data ->> 'state'::text) = 'waiting'::text) AND ((after_data ->> 'state'::text) = 'confirmed'::text))`
- `CREATE INDEX audit_time ON audit_log USING btree (happened_at)`

## 分区归档 · audit_archive

`audit_archive(id, happened_at, actor_id, transaction_id, entity, object_id, operation, before_data, after_data)`

| 字段 | 类型 | 允许 NULL | 默认值 |
|---|---|---|---|
| id | bigint | 否 | — |
| happened_at | timestamp with time zone | 否 | — |
| actor_id | integer | 是 | — |
| transaction_id | xid8 | 否 | — |
| entity | text | 否 | — |
| object_id | integer | 否 | — |
| operation | text | 否 | — |
| before_data | jsonb | 是 | — |
| after_data | jsonb | 是 | — |

**完整性约束、索引与触发器**

- `FOREIGN KEY (actor_id) REFERENCES users(id)`
- `PRIMARY KEY (happened_at, id)`
- `CHECK ((operation = ANY (ARRAY['INSERT'::text, 'UPDATE'::text, 'DELETE'::text])))`
- `CREATE INDEX archived_cursor ON ONLY audit_archive USING btree (id DESC)`
- `CREATE UNIQUE INDEX audit_archive_pkey ON ONLY audit_archive USING btree (happened_at, id)`

## 视图与存储过程

### 视图 accounting_errors

`problem text, equipment_id integer, department_id integer, day date, booking_id integer`

### 视图 allocation_errors

`booking_id integer, state text, quantity integer, unit integer, allocated bigint, first_unit integer`

### 视图 attendance_records

`booking_id integer, checked_at timestamp with time zone, attendance text`

### 视图 audit_history

`id bigint, happened_at timestamp with time zone, actor_id integer, transaction_id xid8, entity text, object_id integer, operation text, before_data jsonb, after_data jsonb`

### 视图 audit_summary

`id bigint, happened_at timestamp with time zone, actor_id integer, transaction_id xid8, entity text, object_id integer, operation text`

### 视图 booking_timeline

`id bigint, booking_id integer, recorded_at timestamp with time zone, baseline boolean, previous_state text, state text`

### 视图 calendar_errors

`equipment_id integer, unit integer, span tsrange`

### 视图 calendar_source

`equipment_id integer, unit integer, span tsrange`

### 视图 current_promotions

`promoted integer`

### 视图 daily_capacity

`equipment_id integer, day date, booked integer, service integer, capacity integer`

### 视图 department_usage

`id integer, name character varying(50), bookings integer, hours integer, present integer, missed integer, attendance_rate numeric`

### 视图 history_errors

`booking_id integer`

### 视图 monthly_ranking

`month date, department_id integer, equipment_id integer, bookings integer, hours bigint, through_day date, refreshed_at timestamp with time zone, position bigint, percent numeric`

### 物化视图 monthly_usage

`month date, department_id integer, equipment_id integer, bookings integer, hours bigint, through_day date, refreshed_at timestamp with time zone`

### 视图 my_departments

`department_id integer`

### 视图 quota_errors

`equipment_id integer, department_id integer, day date, recorded integer, expected integer`

### 视图 quota_totals

`equipment_id integer, department_id integer, day date, used integer`

### 视图 schedule

`id integer, equipment_id integer, user_id integer, starts timestamp without time zone, ends timestamp without time zone, purpose character varying(200), state text, created_at timestamp with time zone, status text, unit integer, quantity integer, invalid_reason character varying(200), units integer[]`

### 视图 unit_gaps

`equipment_id integer, unit integer, day date, gaps tsmultirange`

### 视图 waitlist_progress

`booking_id integer, earlier integer, available integer, remaining integer, eligible boolean`

### 存储过程

- `cancel_booking(IN actor integer, IN bid integer)`
- `cancel_booking(IN actor integer, IN bid integer, IN expected_state text)`
- `cancel_window(IN wid integer)`
- `check_in(IN actor integer, IN bid integer)`
- `grant_report(IN reader name, IN dept integer)`
- `promote_waiting(IN eid integer)`
- `set_quota(IN eid integer, IN dept integer, IN target date, IN hours integer)`
