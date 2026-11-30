import test from "node:test";
import assert from "node:assert/strict";
import { validateCompanyDataGraph } from "../lib/company-data-graph.js";
const companies=[{id:"company-a"},{id:"company-b"}];
const memberships=[
{id:"member-a",user_id:"user-a",company_id:"company-a",status:"active",capabilities:["finance.create","finance.receive_payment"]},
{id:"member-b",user_id:"user-b",company_id:"company-b",status:"active",capabilities:["finance.create","finance.receive_payment"]},
{id:"staff-a",user_id:"staff-a",company_id:"company-a",status:"active",capabilities:["finance.receive_payment"]},
{id:"staff-b",user_id:"staff-b",company_id:"company-b",status:"active",capabilities:["finance.create"]}
];
const orders=[{id:"order-a",company_id:"company-a",created_by_membership_id:"staff-a"},{id:"order-b",company_id:"company-b",created_by_membership_id:"staff-b"}];
const financeEntries=[
{id:"income-a",company_id:"company-a",order_id:"order-a",actor_membership_id:"staff-a",entry_type:"income",amount:120000,required_capability:"finance.receive_payment"},
{id:"expense-b",company_id:"company-b",order_id:null,actor_membership_id:"staff-b",entry_type:"expense",amount:30000,required_capability:"finance.create"}
];
test("accepts isolated company, staff, order, and finance graph",()=>{
 const r=validateCompanyDataGraph({companies,memberships,orders,financeEntries});
 assert.equal(r.ok,true); assert.deepEqual(r.counts,{companies:2,memberships:4,orders:2,financeEntries:2});
});
test("rejects order created by another company's staff",()=>{
 assert.deepEqual(validateCompanyDataGraph({companies,memberships,orders:[{...orders[0],created_by_membership_id:"staff-b"}]}),{ok:false,reason:"cross_company_order_creator"});
});
test("rejects unknown company references on membership and order",()=>{
 assert.equal(validateCompanyDataGraph({companies,memberships:[{...memberships[0],company_id:"missing"}],orders:[]}).reason,"membership_company_missing");
 assert.equal(validateCompanyDataGraph({companies,memberships,orders:[{...orders[0],company_id:"missing"}]}).reason,"order_company_missing");
});
test("rejects missing or suspended order creator",()=>{
 assert.equal(validateCompanyDataGraph({companies,memberships,orders:[{...orders[0],created_by_membership_id:"missing"}]}).reason,"order_creator_membership_missing");
 const ms=memberships.map(m=>m.id==="staff-a"?{...m,status:"suspended"}:m);
 assert.equal(validateCompanyDataGraph({companies,memberships:ms,orders:[orders[0]]}).reason,"order_creator_membership_inactive");
});
test("rejects finance entry linked to another company's order",()=>{
 assert.equal(validateCompanyDataGraph({companies,memberships,orders,financeEntries:[{...financeEntries[0],order_id:"order-b"}]}).reason,"cross_company_finance_parent_order");
});
test("rejects finance actor from another company",()=>{
 assert.equal(validateCompanyDataGraph({companies,memberships,orders,financeEntries:[{...financeEntries[0],actor_membership_id:"staff-b"}]}).reason,"cross_company_finance_actor");
});
test("rejects finance entry created by suspended staff",()=>{
 const ms=memberships.map(m=>m.id==="staff-a"?{...m,status:"suspended"}:m);
 const entry={...financeEntries[0],order_id:null};
 assert.equal(validateCompanyDataGraph({companies,memberships:ms,orders:[],financeEntries:[entry]}).reason,"finance_actor_membership_inactive");
});
test("rejects payment without payment capability",()=>{
 const entry={...financeEntries[0],company_id:"company-b",order_id:"order-b",actor_membership_id:"staff-b",required_capability:"finance.receive_payment"};
 assert.equal(validateCompanyDataGraph({companies,memberships,orders,financeEntries:[entry]}).reason,"finance_capability_forbidden");
});
test("rejects invalid finance amount, type, or capability",()=>{
 assert.equal(validateCompanyDataGraph({companies,memberships,orders,financeEntries:[{...financeEntries[0],amount:0}]}).reason,"finance_amount_invalid");
 assert.equal(validateCompanyDataGraph({companies,memberships,orders,financeEntries:[{...financeEntries[0],entry_type:"transfer"}]}).reason,"finance_entry_type_invalid");
 assert.equal(validateCompanyDataGraph({companies,memberships,orders,financeEntries:[{...financeEntries[0],required_capability:"finance.root"}]}).reason,"finance_capability_invalid");
});
test("rejects duplicate finance IDs and malformed graph input",()=>{
 assert.equal(validateCompanyDataGraph({companies,memberships,orders,financeEntries:[...financeEntries,financeEntries[0]]}).reason,"finance_entry_duplicate_id");
 assert.deepEqual(validateCompanyDataGraph({companies:null,memberships,orders}),{ok:false,reason:"invalid_graph_input"});
});

test("rejects duplicate membership for the same user in one company",()=>{
 const duplicate={...memberships[0],id:"member-a-duplicate"};
 assert.equal(validateCompanyDataGraph({companies,memberships:[...memberships,duplicate],orders:[]}).reason,"duplicate_company_membership");
});

test("allows the same user to belong to different companies",()=>{
 const crossCompanyMembership={id:"member-a-company-b",user_id:"user-a",company_id:"company-b",status:"active",capabilities:["finance.create"]};
 const r=validateCompanyDataGraph({companies,memberships:[...memberships,crossCompanyMembership],orders:[],financeEntries:[]});
 assert.equal(r.ok,true);
 assert.equal(r.counts.memberships,5);
});
test("rejects a membership without a valid user ID",()=>{
 for (const user_id of [null,"","   ",42]) {
  assert.equal(validateCompanyDataGraph({companies,memberships:[{...memberships[0],user_id}],orders:[]}).reason,"membership_user_missing");
 }
});

test("rejects duplicate membership when user ID differs only by surrounding whitespace",()=>{
 const padded={...memberships[0],id:"member-a-padded",user_id:" user-a "};
 assert.equal(validateCompanyDataGraph({companies,memberships:[...memberships,padded],orders:[]}).reason,"duplicate_company_membership");
});
