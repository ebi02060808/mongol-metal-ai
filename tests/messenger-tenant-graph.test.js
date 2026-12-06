import test from "node:test";
import assert from "node:assert/strict";
import { validateMessengerTenantGraph } from "../lib/messenger-tenant-graph.js";
const companies=[{id:"co-a",status:"active"},{id:"co-b",status:"active"}];
const pageConnections=[
{id:"pc-a",company_id:"co-a",page_id:"page-a",status:"active"},
{id:"pc-b",company_id:"co-b",page_id:"page-b",status:"active"}
];
const orders=[{id:"order-a",company_id:"co-a"},{id:"order-b",company_id:"co-b"}];
const sessions=[
{id:"session-a",company_id:"co-a",page_connection_id:"pc-a",page_id:"page-a",order_id:"order-a"},
{id:"session-b",company_id:"co-b",page_connection_id:"pc-b",page_id:"page-b",order_id:"order-b"}
];
const photos=[
{id:"photo-a",company_id:"co-a",session_id:"session-a",order_id:"order-a",storage_path:"co-a/orders/order-a/photo.jpg"},
{id:"photo-b",company_id:"co-b",session_id:"session-b",order_id:"order-b",storage_path:"co-b/orders/order-b/photo.jpg"}
];
const valid=()=>({companies,pageConnections,orders,sessions,photos});
test("accepts two isolated Page, session, order and photo graphs",()=>{
 const r=validateMessengerTenantGraph(valid()); assert.equal(r.ok,true);
 assert.deepEqual(r.counts,{companies:2,pageConnections:2,orders:2,sessions:2,photos:2});
});
test("rejects duplicate active Facebook Page IDs across companies",()=>{
 const x=valid(); x.pageConnections=[...pageConnections,{id:"pc-x",company_id:"co-b",page_id:"page-a",status:"active"}];
 assert.equal(validateMessengerTenantGraph(x).reason,"duplicate_active_page_id");
});
test("rejects Page connection for unknown company",()=>{
 const x=valid(); x.pageConnections=[{...pageConnections[0],company_id:"missing"}];
 assert.equal(validateMessengerTenantGraph(x).reason,"page_connection_company_missing");
});
test("rejects active Page connection for suspended company",()=>{
 const x=valid(); x.companies=[{id:"co-a",status:"suspended"},companies[1]];
 assert.equal(validateMessengerTenantGraph(x).reason,"page_connection_company_inactive");
});
test("rejects session routed through another company's Page",()=>{
 const x=valid(); x.sessions=[{...sessions[0],page_connection_id:"pc-b",page_id:"page-b"}];
 assert.equal(validateMessengerTenantGraph(x).reason,"cross_company_session_page");
});
test("rejects session whose Page ID does not match integration",()=>{
 const x=valid(); x.sessions=[{...sessions[0],page_id:"spoofed-page"}];
 assert.equal(validateMessengerTenantGraph(x).reason,"session_page_id_mismatch");
});
test("rejects session linked to another company's order",()=>{
 const x=valid(); x.sessions=[{...sessions[0],order_id:"order-b"}];
 assert.equal(validateMessengerTenantGraph(x).reason,"cross_company_session_order");
});
test("rejects photo linked to another company's session or order",()=>{
 const x=valid(); x.photos=[{...photos[0],session_id:"session-b"}];
 assert.equal(validateMessengerTenantGraph(x).reason,"cross_company_photo_session");
 const y=valid(); y.photos=[{...photos[0],order_id:"order-b",storage_path:"co-a/orders/order-b/photo.jpg"}];
 assert.equal(validateMessengerTenantGraph(y).reason,"cross_company_photo_order");
});
test("rejects photo storage paths outside company/order prefix or with traversal",()=>{
 const x=valid(); x.photos=[{...photos[0],storage_path:"co-b/orders/order-a/photo.jpg"}];
 assert.equal(validateMessengerTenantGraph(x).reason,"photo_storage_path_invalid");
 const y=valid(); y.photos=[{...photos[0],storage_path:"co-a/orders/order-a/../secret.jpg"}];
 assert.equal(validateMessengerTenantGraph(y).reason,"photo_storage_path_invalid");
});
test("rejects photo whose order differs from its session order",()=>{
 const x=valid(); x.photos=[{...photos[0],order_id:"order-b",storage_path:"co-a/orders/order-b/photo.jpg"}];
 assert.equal(validateMessengerTenantGraph(x).reason,"cross_company_photo_order");
});
test("rejects inactive integration and malformed graph input",()=>{
 const x=valid(); x.pageConnections=[{...pageConnections[0],status:"inactive"},pageConnections[1]];
 assert.equal(validateMessengerTenantGraph(x).reason,"session_inactive_integration");
 assert.equal(validateMessengerTenantGraph({...valid(),photos:null}).reason,"invalid_graph_input");
});
test("rejects photo linked to a different order in the same company than its session",()=>{
 const x=valid();
 x.orders=[...orders,{id:"order-a2",company_id:"co-a"}];
 x.photos=[{...photos[0],order_id:"order-a2",storage_path:"co-a/orders/order-a2/photo.jpg"}];
 assert.equal(validateMessengerTenantGraph(x).reason,"photo_session_order_mismatch");
});
test("rejects photo whose parent order does not exist",()=>{
 const x=valid();
 x.photos=[{...photos[0],order_id:"missing-order",storage_path:"co-a/orders/missing-order/photo.jpg"}];
 assert.equal(validateMessengerTenantGraph(x).reason,"photo_parent_order_missing");
});
test("allows duplicate Messenger order numbers across companies when IDs preserve tenant links",()=>{
 const x=valid();
 x.sessions=sessions.map(session=>({...session,order_number:"MP-100"}));
 const result=validateMessengerTenantGraph(x);
 assert.equal(result.ok,true);
 assert.equal(x.sessions[0].order_number,x.sessions[1].order_number);
 assert.equal(x.photos[0].session_id,"session-a");
 assert.equal(x.photos[1].session_id,"session-b");
});


test("rejects empty and dot-segment photo object paths",()=>{
 const cases=[
  "co-a/orders/order-a/",
  "co-a/orders/order-a//photo.jpg",
  "co-a/orders/order-a/./photo.jpg",
  "co-a/orders/order-a/../photo.jpg"
 ];
 for(const storage_path of cases){
  const x=valid();
  x.photos=[{...photos[0],storage_path}];
  assert.equal(validateMessengerTenantGraph(x).reason,"photo_storage_path_invalid",storage_path);
 }
});

test("allows harmless double dots inside a photo filename",()=>{
 const x=valid();
 x.photos=[{...photos[0],storage_path:"co-a/orders/order-a/photo..jpg"}];
 assert.equal(validateMessengerTenantGraph(x).ok,true);
});
