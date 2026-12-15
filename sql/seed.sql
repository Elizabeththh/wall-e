INSERT INTO users(account,name,password_hash,admin)
SELECT account,name,crypt('Wall-e2026',gen_salt('bf',10)),admin FROM (VALUES
  ('student','林知夏',false),('chen','陈宇',false),('zhou','周宁',false),
  ('new','沈一帆',false),('admin','许老师',true)
) s(account,name,admin);

INSERT INTO applications(user_id,level,proof,reviewer,reviewed_at,decision,valid_until)
VALUES (1,2,'分析测试中心培训 026',5,now(),'approved',current_date+365),
       (2,3,'分析测试中心培训 012',5,now(),'approved',current_date+365),
       (3,3,'分析测试中心培训 018',5,now(),'approved',current_date+365);
INSERT INTO applications(user_id,level,proof) VALUES (4,1,'基础安全培训合格，编号 2026-105');

INSERT INTO equipment(name,model,room,category,specs,level,state) VALUES
('场发射扫描电镜','SU9000','A 栋 301','显微成像','分辨率 0.4 nm · 加速电压 0.5–30 kV',3,'online'),
('激光共聚焦显微镜','LSM 980','A 栋 302','显微成像','405 / 488 / 561 / 640 nm · 多通道荧光成像',2,'online'),
('高效液相色谱仪','1260 Infinity II','B 栋 201','色谱分析','流速 0.001–10 mL/min · 二极管阵列检测',2,'online'),
('紫外可见分光光度计','UV-2600i','B 栋 205','光谱分析','波长 185–900 nm · 双光束',1,'online'),
('X 射线衍射仪','D8 Advance','A 栋 106','材料表征','Cu 靶 · 角度范围 3–140°',3,'maintenance'),
('高速冷冻离心机','Centrifuge 5427 R','C 栋 102','样品制备','最高转速 16,220 rpm · 温控 −11 至 40 ℃',1,'online'),
('傅里叶红外光谱仪','Nicolet iS50','B 栋 208','光谱分析','扫描范围 4000–400 cm⁻¹ · ATR 附件',2,'online'),
('原子力显微镜','Dimension Icon','A 栋 303','显微成像','最大扫描范围 90 × 90 μm · 轻敲模式',3,'online');

INSERT INTO bookings(equipment_id,user_id,starts,ends,purpose,state)
SELECT eid,uid,current_date+d+a*interval '1 hour',current_date+d+z*interval '1 hour','样品分析','confirmed'
FROM generate_series(-1,6) d CROSS JOIN (VALUES
 (1,2,9,12),(1,3,14,16),(1,2,18,21),
 (2,2,8,10),(2,1,12,15),(2,3,17,19),
 (3,3,10,13),(3,2,15,18),
 (4,2,9,11),(4,3,13,16),(4,2,19,21),
 (6,3,8,10),(6,2,14,17),(7,2,12,14),(7,3,16,20),(8,2,9,12)
) slots(eid,uid,a,z) WHERE d<2 OR (eid+a+d)%3=0;
INSERT INTO bookings(equipment_id,user_id,starts,ends,purpose,state)
VALUES (2,3,current_date+1+time '12:00',current_date+1+time '14:00','细胞成像','waiting');
