import { supabase } from './supabase.client';
export type ScheduleHistory = { id:string; old_service_date:string|null;new_service_date:string;reason:string;created_at:string };
export async function loadOrderSchedule(orderId:string) {
 const [order,ready,history]=await Promise.all([
  supabase.from('orders').select('service_date,selected_payment_method,status,driver_id,truck_id').eq('id',orderId).single(),
  supabase.rpc('order_payment_ready_for_dispatch',{p_order_id:orderId}),
  supabase.from('admin_order_schedule_history').select('id,old_service_date,new_service_date,reason,created_at').eq('order_id',orderId).order('created_at',{ascending:false}).limit(20),
 ]);
 if(order.error||ready.error||history.error)throw new Error(order.error?.message||ready.error?.message||history.error?.message||'Could not load schedule and dispatch eligibility.');
 return {order:order.data as {service_date:string|null;selected_payment_method:string|null;status:string;driver_id:string|null;truck_id:string|null},ready:ready.data===true,history:(history.data??[]) as ScheduleHistory[]};
}
export async function rescheduleOrder(orderId:string,newDate:string,expectedDate:string|null,reason:string) {
 const {error}=await supabase.rpc('admin_reschedule_order',{p_order_id:orderId,p_service_date:newDate,p_expected_date:expectedDate,p_reason:reason.trim()});
 if(error)throw new Error(error.message);
}
