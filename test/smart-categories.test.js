import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyExpense,classifyIncome} from '../src/categories.js';

const expenseCases=[
  ['beli micellar water 45rb','Skincare'],
  ['beli cos rx 180rb','Skincare'],
  ['COSRX serum snail mucin','Skincare'],
  ['wardah sunscreen','Skincare'],
  ['glad2glow moisturizer','Skincare'],
  ['beli nasi goreng 25rb','Makanan & Minuman'],
  ['ayam geprek dan es teh','Makanan & Minuman'],
  ['kopi kenangan','Makanan & Minuman'],
  ['gofood nasi padang','Makanan & Minuman'],
  ['indomaret beli beras telur','Groceries'],
  ['alfamart micellar water','Skincare'],
  ['isi pertamax 100rb','BBM'],
  ['grabcar ke bandara','Transportasi Online'],
  ['bayar tol dan parkir','Parkir & Tol'],
  ['ganti oli motor','Servis Kendaraan'],
  ['paket data telkomsel','Internet & Pulsa'],
  ['bayar listrik PLN','Tagihan Rumah'],
  ['beli pampers','Anak & Bayi'],
  ['netflix bulanan','Langganan Digital'],
  ['top up gopay','Top Up E-Wallet'],
  ['tarik tunai atm','Tarik Tunai'],
  ['tokopedia beli mouse logitech','Elektronik']
];

test('smart classifier recognizes products, brands, foods, transport, bills, and wallet intents',()=>{
  for(const [text,expected] of expenseCases){
    assert.equal(classifyExpense(text).category,expected,`${text} should be ${expected}`);
  }
});

test('income classifier recognizes common income descriptions',()=>{
  assert.equal(classifyIncome('gaji september').category,'Gaji');
  assert.equal(classifyIncome('THR kantor').category,'Bonus & Tunjangan');
  assert.equal(classifyIncome('fee freelance desain').category,'Usaha & Freelance');
  assert.equal(classifyIncome('refund tiket').category,'Refund & Cashback');
});
