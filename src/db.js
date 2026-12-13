const coreSchema = [
 `CREATE TABLE IF NOT EXISTS households (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, role TEXT NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, name TEXT NOT NULL, holder TEXT NOT NULL, kind TEXT NOT NULL, opening_balance INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS transactions (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('income','expense','transfer')), amount INTEGER NOT NULL CHECK (amount > 0), title TEXT NOT NULL, category TEXT NOT NULL, person TEXT NOT NULL, member_id TEXT, account_id TEXT NOT NULL, to_account_id TEXT, occurred_on TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '')`,
 `CREATE TABLE IF NOT EXISTS shortcut_tokens (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, account_id TEXT, created_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS balance_adjustments (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, account_id TEXT NOT NULL, balance_before INTEGER NOT NULL, balance_after INTEGER NOT NULL, difference INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL)`,
 `CREATE INDEX IF NOT EXISTS idx_accounts_household ON accounts(household_id)`,
 `CREATE INDEX IF NOT EXISTS idx_transactions_household_date ON transactions(household_id, occurred_on)`,
 `CREATE INDEX IF NOT EXISTS idx_balance_adjustments_account ON balance_adjustments(household_id, account_id, created_at)`
];

const financeSchema = [
 `CREATE TABLE IF NOT EXISTS budgets (household_id TEXT NOT NULL, month TEXT NOT NULL, expected_income INTEGER NOT NULL DEFAULT 0, needs_limit INTEGER NOT NULL DEFAULT 0, wants_limit INTEGER NOT NULL DEFAULT 0, savings_target INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY (household_id, month))`,
 `CREATE TABLE IF NOT EXISTS budget_items (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, month TEXT NOT NULL, person TEXT NOT NULL, owner_type TEXT NOT NULL DEFAULT 'member', member_id TEXT, group_name TEXT NOT NULL CHECK (group_name IN ('primary','secondary','saving','debt')), label TEXT NOT NULL, categories TEXT NOT NULL DEFAULT '', target_min INTEGER NOT NULL DEFAULT 0, target_max INTEGER NOT NULL DEFAULT 0, cadence TEXT NOT NULL DEFAULT 'monthly' CHECK (cadence IN ('monthly','weekly')), sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS goals (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, name TEXT NOT NULL, target_amount INTEGER NOT NULL CHECK (target_amount > 0), current_amount INTEGER NOT NULL DEFAULT 0 CHECK (current_amount >= 0), target_date TEXT NOT NULL DEFAULT '', icon TEXT NOT NULL DEFAULT '🎯', created_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS recurring_rules (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('income','expense','transfer')), title TEXT NOT NULL, amount INTEGER NOT NULL CHECK (amount > 0), category TEXT NOT NULL, owner_type TEXT NOT NULL DEFAULT 'member', member_id TEXT, person TEXT NOT NULL DEFAULT '', account_id TEXT NOT NULL, to_account_id TEXT, frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly')), day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 31), start_date TEXT NOT NULL, end_date TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS recurring_instances (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, rule_id TEXT NOT NULL, due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','skipped')), transaction_id TEXT, paid_at TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, UNIQUE(rule_id,due_date))`,
 `CREATE INDEX IF NOT EXISTS idx_recurring_rules_household ON recurring_rules(household_id, active, day_of_month)`,
 `CREATE INDEX IF NOT EXISTS idx_recurring_instances_household_due ON recurring_instances(household_id, due_date, status)`
];

async function columns(db,table){
 const result=await db.exec(`PRAGMA table_info(${table})`);
 return new Set((result.rows||[]).map(c=>c.name));
}
async function addColumn(db,table,name,definition){
 await addColumns(db,table,{[name]:definition});
}

export async function init(db) {
 // Buat tabel dasar lebih dulu, lalu migrasikan instalasi lama secara additive.
 for (const sql of coreSchema) await db.exec(sql);
 await addColumn(db,'shortcut_tokens','account_id','TEXT');
 await addColumn(db,'transactions','member_id','TEXT');
 await addColumn(db,'transactions','updated_at',"TEXT NOT NULL DEFAULT ''");
 // Nama lama tetap disimpan sebagai snapshot tampilan, tetapi member_id menjadi relasi kanonik.
 await db.exec(`UPDATE transactions SET member_id=(SELECT u.id FROM users u WHERE u.household_id=transactions.household_id AND lower(u.name)=lower(transactions.person) LIMIT 1) WHERE member_id IS NULL AND person<>'__family__'`);
 await db.exec(`UPDATE transactions SET updated_at=created_at WHERE updated_at='' OR updated_at IS NULL`);
 await db.exec('CREATE INDEX IF NOT EXISTS idx_transactions_member ON transactions(household_id, member_id, occurred_on)');
 await addColumn(db,'users','google_sub','TEXT');
 await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google ON users(google_sub)');
 await db.exec('CREATE TABLE IF NOT EXISTS invites (code_hash TEXT PRIMARY KEY,household_id TEXT NOT NULL,expires_at TEXT NOT NULL,used_by TEXT)');
}

// Migrasi tiap modul dipisahkan agar tabel lama Goals/Kalender tidak memblokir Budget.
async function addColumns(db,table,fields){
 const before=await columns(db,table);
 for(const [name,definition] of Object.entries(fields)){
  if(before.has(name))continue;
  try{await db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);}
  catch(error){
   // Un autre isolate peut avoir ajouté la même colonne en parallèle.
   if(!(await columns(db,table)).has(name))throw error;
  }
 }
 return before;
}
export async function initFinance(db,module='all') {
 if(module==='all'){
  for(const name of ['budget','goals','recurring'])await initFinance(db,name);
  return;
 }
 if(module==='budget'){
  const oldColumns=await columns(db,'budgets');
  if(oldColumns.size&&!oldColumns.has('month')&&oldColumns.has('category')&&oldColumns.has('monthly_limit')){
   try{await db.exec('ALTER TABLE budgets RENAME TO budgets_legacy_category');}
   catch(error){if(!(await columns(db,'budgets')).has('month'))throw error;}
  }
  for(const sql of financeSchema.slice(0,2))await db.exec(sql);
  await addColumns(db,'budgets',{
   expected_income:'INTEGER NOT NULL DEFAULT 0',needs_limit:'INTEGER NOT NULL DEFAULT 0',
   wants_limit:'INTEGER NOT NULL DEFAULT 0',savings_target:'INTEGER NOT NULL DEFAULT 0',updated_at:"TEXT NOT NULL DEFAULT ''"
  });
  await addColumns(db,'budget_items',{
   owner_type:"TEXT NOT NULL DEFAULT 'member'",member_id:'TEXT',categories:"TEXT NOT NULL DEFAULT ''",
   target_min:'INTEGER NOT NULL DEFAULT 0',target_max:'INTEGER NOT NULL DEFAULT 0',cadence:"TEXT NOT NULL DEFAULT 'monthly'",
   sort_order:'INTEGER NOT NULL DEFAULT 0',created_at:"TEXT NOT NULL DEFAULT ''",updated_at:"TEXT NOT NULL DEFAULT ''"
  });
  await db.exec(`UPDATE budget_items SET owner_type='family',member_id=NULL WHERE person='__family__'`);
  await db.exec(`UPDATE budget_items SET owner_type='member',member_id=(SELECT u.id FROM users u WHERE u.household_id=budget_items.household_id AND lower(u.name)=lower(budget_items.person) LIMIT 1) WHERE person<>'__family__' AND member_id IS NULL`);
  await db.exec('CREATE INDEX IF NOT EXISTS idx_budget_items_owner ON budget_items(household_id, month, owner_type, member_id, group_name, sort_order)');
  const legacy=await one(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='budgets_legacy_category'");
  if(legacy){
   await db.exec('CREATE TABLE IF NOT EXISTS ourwallet_migrations (name TEXT PRIMARY KEY,applied_at TEXT NOT NULL)');
   if(!(await one(db,"SELECT name FROM ourwallet_migrations WHERE name='legacy-category-budget-v1'"))){
    const ts=new Date().toISOString(),month=ts.slice(0,7);
    await db.exec(`WITH legacy AS (
     SELECT 'legacy-budget-'||household_id||'-'||rowid AS new_id,household_id,category,monthly_limit,
      CASE category WHEN 'Makanan' THEN 'Makanan & Minuman' WHEN 'Belanja' THEN 'Groceries'
       WHEN 'Transportasi' THEN 'BBM|Transportasi Online|Parkir & Tol|Transportasi Publik|Servis Kendaraan'
       WHEN 'Tagihan' THEN 'Tagihan Rumah' WHEN 'Tabungan' THEN 'Tabungan & Investasi' ELSE category END AS mapped
     FROM budgets_legacy_category
    ) INSERT OR IGNORE INTO budget_items (id,household_id,month,person,owner_type,member_id,group_name,label,categories,target_min,target_max,cadence,sort_order,created_at,updated_at)
    SELECT new_id,household_id,?,'__family__','family',NULL,
     CASE WHEN category='Tabungan' THEN 'saving' ELSE 'primary' END,category,
     CASE WHEN mapped=category THEN category ELSE category||'|'||mapped END,monthly_limit,monthly_limit,'monthly',0,?,?
    FROM legacy WHERE monthly_limit>=0 AND monthly_limit<=1000000000000
     AND NOT EXISTS (SELECT 1 FROM budget_items b WHERE b.household_id=legacy.household_id AND b.month=? AND b.owner_type='family'
      AND (instr('|'||b.categories||'|','|'||legacy.category||'|')>0 OR instr('|'||b.categories||'|','|'||legacy.mapped||'|')>0))`,[month,ts,ts,month]);
    await db.exec("INSERT OR IGNORE INTO ourwallet_migrations VALUES ('legacy-category-budget-v1',?)",[ts]);
   }
  }
  return;
 }
 if(module==='goals'){
  await db.exec(financeSchema[2]);
  const before=await addColumns(db,'goals',{
   current_amount:'INTEGER NOT NULL DEFAULT 0',target_date:"TEXT NOT NULL DEFAULT ''",icon:"TEXT NOT NULL DEFAULT '🎯'",created_at:"TEXT NOT NULL DEFAULT ''"
  });
  if(!before.has('current_amount')&&before.has('saved_amount'))await db.exec('UPDATE goals SET current_amount=MAX(0,COALESCE(saved_amount,0))');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_goals_household ON goals(household_id, created_at)');
  return;
 }
 if(module==='recurring'){
  for(const sql of financeSchema.slice(3,5))await db.exec(sql);
  await addColumns(db,'recurring_rules',{
   type:"TEXT NOT NULL DEFAULT 'expense'",amount:'INTEGER NOT NULL DEFAULT 0',category:"TEXT NOT NULL DEFAULT 'Lainnya'",
   owner_type:"TEXT NOT NULL DEFAULT 'member'",member_id:'TEXT',person:"TEXT NOT NULL DEFAULT ''",account_id:"TEXT NOT NULL DEFAULT ''",to_account_id:'TEXT',
   frequency:"TEXT NOT NULL DEFAULT 'monthly'",day_of_month:'INTEGER NOT NULL DEFAULT 1',start_date:"TEXT NOT NULL DEFAULT ''",end_date:"TEXT NOT NULL DEFAULT ''",note:"TEXT NOT NULL DEFAULT ''",
   active:'INTEGER NOT NULL DEFAULT 0',created_by:"TEXT NOT NULL DEFAULT ''",created_at:"TEXT NOT NULL DEFAULT ''",updated_at:"TEXT NOT NULL DEFAULT ''"
  });
  await addColumns(db,'recurring_instances',{
   status:"TEXT NOT NULL DEFAULT 'pending'",transaction_id:'TEXT',paid_at:"TEXT NOT NULL DEFAULT ''",created_at:"TEXT NOT NULL DEFAULT ''"
  });
  await db.exec("UPDATE recurring_rules SET active=0 WHERE amount<=0 OR account_id='' OR start_date=''");
  for(const sql of financeSchema.slice(5))await db.exec(sql);
  await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_recurring_rule_date ON recurring_instances(rule_id,due_date)');
  return;
 }
 throw new Error('Modul database tidak dikenal.');
}

function cell(v){ if(v===null||v===undefined) return {type:'null'}; return {type:Number.isInteger(v)?'integer':'text',value:String(v)}; }
export function tursoAdapter(env) {
 const raw=env.TURSO_DATABASE_URL;
 if (!raw||!env.TURSO_AUTH_TOKEN) throw new Error('Turso belum dikonfigurasi di server.');
 const url=raw.replace(/^(libsql|turso):\/\//,'https://').replace(/\/$/,'')+'/v2/pipeline';
 if (!url.startsWith('https://')) throw new Error('URL Turso harus menggunakan koneksi aman.');
 return {async exec(sql,args=[]) {
   const response=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${env.TURSO_AUTH_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({requests:[{type:'execute',stmt:{sql,args:args.map(cell)}},{type:'close'}]})});
   if(!response.ok) throw new Error(`Turso gagal merespons (${response.status}).`);
   const data=await response.json(); const item=data.results?.[0];
   if(item?.type!=='ok') throw new Error(item?.error?.message||'Kueri database gagal.');
   const result=item.response.result;
   return {rows:result.rows.map(row=>Object.fromEntries(row.map((value,i)=>[result.cols[i].name,value.type==='null'?null:value.type==='integer'?Number(value.value):value.value]))),affected:result.affected_row_count};
 }};
}
export const one=async(db,sql,args=[]) => (await db.exec(sql,args)).rows[0]||null;
export const all=async(db,sql,args=[]) => (await db.exec(sql,args)).rows;
