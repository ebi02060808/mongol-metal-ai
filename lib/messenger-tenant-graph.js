/**
 * Pure synthetic Messenger tenant graph validator.
 * No Meta calls, credentials, database access, or runtime authorization.
 * Real webhook/API handlers must independently verify signatures and scope queries.
 */
export function validateMessengerTenantGraph({ companies, pageConnections, orders, sessions, photos }) {
  if (![companies,pageConnections,orders,sessions,photos].every(Array.isArray)) {
    return { ok:false, reason:"invalid_graph_input" };
  }
  const checkIds=(rows,label)=>{
    const ids=rows.map(x=>x?.id);
    if(ids.some(x=>typeof x!=="string"||!x.trim())) return {ok:false,reason:`${label}_missing_id`};
    if(new Set(ids).size!==ids.length) return {ok:false,reason:`${label}_duplicate_id`};
    return {ok:true};
  };
  for(const [rows,label] of [[companies,"company"],[pageConnections,"page_connection"],[orders,"order"],[sessions,"session"],[photos,"photo"]]){
    const result=checkIds(rows,label); if(!result.ok)return result;
  }
  const companyById=new Map(companies.map(x=>[x.id,x]));
  const connectionById=new Map(pageConnections.map(x=>[x.id,x]));
  const orderById=new Map(orders.map(x=>[x.id,x]));
  const sessionById=new Map(sessions.map(x=>[x.id,x]));
  const activePageIds=new Set();
  for(const connection of pageConnections){
    const company=companyById.get(connection.company_id);
    if(!company)return {ok:false,reason:"page_connection_company_missing"};
    if(typeof connection.page_id!=="string"||!connection.page_id.trim())return {ok:false,reason:"page_id_missing"};
    if(!["active","inactive"].includes(connection.status))return {ok:false,reason:"page_connection_status_invalid"};
    if(connection.status==="active"){
      if(company.status!=="active")return {ok:false,reason:"page_connection_company_inactive"};
      if(activePageIds.has(connection.page_id))return {ok:false,reason:"duplicate_active_page_id"};
      activePageIds.add(connection.page_id);
    }
  }
  for(const order of orders){
    if(!companyById.has(order.company_id))return {ok:false,reason:"order_company_missing"};
  }
  for(const session of sessions){
    const company=companyById.get(session.company_id);
    if(!company)return {ok:false,reason:"session_company_missing"};
    const connection=connectionById.get(session.page_connection_id);
    if(!connection)return {ok:false,reason:"session_page_connection_missing"};
    if(connection.status!=="active"||company.status!=="active")return {ok:false,reason:"session_inactive_integration"};
    if(connection.company_id!==session.company_id)return {ok:false,reason:"cross_company_session_page"};
    if(connection.page_id!==session.page_id)return {ok:false,reason:"session_page_id_mismatch"};
    if(session.order_id!=null){
      const order=orderById.get(session.order_id);
      if(!order)return {ok:false,reason:"session_order_missing"};
      if(order.company_id!==session.company_id)return {ok:false,reason:"cross_company_session_order"};
    }
  }
  for(const photo of photos){
    if(!companyById.has(photo.company_id))return {ok:false,reason:"photo_company_missing"};
    const session=sessionById.get(photo.session_id);
    if(!session)return {ok:false,reason:"photo_session_missing"};
    if(session.company_id!==photo.company_id)return {ok:false,reason:"cross_company_photo_session"};
    if(!photo.order_id)return {ok:false,reason:"photo_order_missing"};
    const order=orderById.get(photo.order_id);
    if(!order)return {ok:false,reason:"photo_parent_order_missing"};
    if(order.company_id!==photo.company_id)return {ok:false,reason:"cross_company_photo_order"};
    const prefix=`${photo.company_id}/orders/${photo.order_id}/`;
    const storagePath = photo.storage_path;
    const relativePath = typeof storagePath === "string" && storagePath.startsWith(prefix)
      ? storagePath.slice(prefix.length)
      : "";
    const pathSegments = relativePath.split("/");
    if (
      !relativePath ||
      pathSegments.some(segment => !segment || segment === "." || segment === "..") ||
      storagePath.startsWith("/")
    ) {
      return {ok:false,reason:"photo_storage_path_invalid"};
    }
    if(session.order_id!=null&&session.order_id!==photo.order_id)return {ok:false,reason:"photo_session_order_mismatch"};
  }
  return {ok:true,counts:{companies:companies.length,pageConnections:pageConnections.length,orders:orders.length,sessions:sessions.length,photos:photos.length}};
}
