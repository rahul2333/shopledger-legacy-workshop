var assert = require('node:assert/strict');
var test = require('node:test');

var invoice = require('../lib/invoice');
var pricing = require('../lib/pricing');
var reports = require('../lib/reports');
var tax = require('../lib/tax');

function riceItem(overrides) {
  var item = {
    id: 1,
    sku: 'RICE-1',
    name: 'Rice',
    hsn: '1006',
    price: 1000,
    qty: 1
  };
  Object.assign(item, overrides || {});
  return item;
}

test('CURRENT BEHAVIOUR: pricing applies the HSN slab and coupon before GST', function () {
  var result = pricing.computeTotals([riceItem()], 'SAVE10');

  assert.deepStrictEqual(result, {
    subtotal: 1000,
    discount: 100,
    taxable: 900,
    tax: 45,
    cgst: 22.5,
    sgst: 22.5,
    total: 945,
    lines: [{
      id: 1,
      name: 'Rice',
      hsn: '1006',
      gstPercent: 5,
      gross: 1000,
      discount: 100,
      taxable: 900,
      tax: 45,
      net: 945
    }]
  });
});

test('invoice matches the amount and GST that pricing billed to the customer', function () {
  var items = [riceItem()];
  var billed = pricing.computeTotals(items, 'SAVE10');
  var result = invoice.computeInvoiceFigures({
    items: items,
    coupon: 'SAVE10'
  });

  assert.equal(result.subtotal, billed.subtotal);
  assert.equal(result.discount, billed.discount);
  assert.equal(result.tax, billed.tax);
  assert.equal(result.cgst, billed.cgst);
  assert.equal(result.sgst, billed.sgst);
  assert.equal(result.total, billed.total);
  assert.equal(result.rows[0].gstPercent, billed.lines[0].gstPercent);
  assert.equal(result.rows[0].lineTax, billed.lines[0].tax);
});

test('invoice uses the HSN slab used by pricing', function () {
  var result = invoice.computeInvoiceFigures({
    items: [riceItem()],
    coupon: ''
  });

  assert.equal(tax.getRateForItem(riceItem()), 0.05);
  assert.equal(result.tax, 50);
  assert.equal(result.cgst, 25);
  assert.equal(result.sgst, 25);
  assert.equal(result.total, 1050);
  assert.equal(result.rows[0].gstPercent, 5);
  assert.equal(result.rows[0].lineTax, 50);
});

test('invoice uses the pricing coupon discount before GST', function () {
  var result = invoice.computeInvoiceFigures({
    items: [riceItem()],
    coupon: 'SAVE10'
  });

  assert.equal(result.subtotal, 1000);
  assert.equal(result.tax, 45);
  assert.equal(result.discount, 100);
  assert.equal(result.total, 945);
});

test('reconciliation matches billed orders and skips cancelled orders', function () {
  var db = {
    orders: [
      {
        id: 7,
        date: '2021-07-01',
        customer: 'Asha',
        items: [riceItem()],
        coupon: 'SAVE10',
        subtotal: 1000,
        discount: 100,
        tax: 45,
        total: 945,
        status: 'completed'
      },
      {
        id: 8,
        date: '2021-07-02',
        items: [riceItem()],
        subtotal: 1000,
        discount: 0,
        tax: 45,
        total: 1045,
        status: 'cancelled'
      }
    ],
    customers: []
  };

  var result = reports.getGstReconciliation(db);

  assert.equal(result.totalChecked, 1);
  assert.equal(result.mismatchCount, 0);
  assert.equal(result.totalDelta, 0);
  assert.deepStrictEqual(result.rows[0], {
    orderId: 7,
    date: '2021-07-01',
    customer: 'Asha',
    coupon: 'SAVE10',
    ledgerSubtotal: 1000,
    ledgerDiscount: 100,
    ledgerTax: 45,
    ledgerTotal: 945,
    invoiceDiscount: 100,
    invoiceTax: 45,
    invoiceTotal: 945,
    delta: 0,
    matched: true
  });
});

test('rendered invoice does not warn when its total matches the billed ledger total', function () {
  var html = invoice.render({
    id: 7,
    date: '2021-07-01',
    customer: 'Asha',
    items: [riceItem()],
    coupon: 'SAVE10',
    total: 945,
    status: 'completed'
  });

  assert.match(html, /Invoice Total<\/td><td class="r">₹945\.00/);
  assert.doesNotMatch(html, /differs from Order Ledger/);
});
