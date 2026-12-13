import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {init,initFinance} from '../src/db.js';

test('older finance tables keep their data and gain fields needed by Budget and Goals',async()=>{
 const database=new DatabaseSync(':memory:');
 database.exec(`CREATE TABLE budgets (household_id TEXT, month TEXT, expected_income INTEGER, needs_limit INTEGER, wants_limit INTEGER, savings_target INTEGER, PRIMARY KEY (household_id,month));
 CREATE TABLE goals (id TEXT PRIMARY KEY, household_id TEXT, name TEXT, target_amount INTEGER, current_amount INTEGER);
 INSERT INTO budgets VALUES ('home','2026-09',1500000,600000,300000,100000);
 INSERT INTO goals VALUES ('goal-1','home','Tabungan',2000000,100000);`);
 const db=localAdapter(database);
 await init(db);
 await initFinance(db);
 await initFinance(db);
 assert.deepEqual({...database.prepare("SELECT expected_income,updated_at FROM budgets WHERE household_id='home'").get()},{expected_income:1500000,updated_at:''});
 assert.deepEqual({...database.prepare("SELECT name,target_date,icon,created_at FROM goals WHERE id='goal-1'").get()},{name:'Tabungan',target_date:'',icon:'🎯',created_at:''});
 assert.ok(database.prepare("SELECT name FROM sqlite_master WHERE name='idx_goals_household'").get());
 database.close();
});
