import { query } from '@/lib/db';
import { requireUser } from './session';
import { uuidSchema } from '@/lib/validation';
export type ProductReviewRow = {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  verified_purchase: boolean;
  created_at: Date;
  full_name: string;
};
export async function productReviews(productId:string){return query<ProductReviewRow>(`SELECT r.id,r.rating,r.title,r.body,r.verified_purchase,r.created_at,u.full_name FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.product_id=$1 AND r.status='APPROVED' ORDER BY r.created_at DESC LIMIT 50`,[productId]);}
export async function createProductReview(input:{productId:string;rating:number;title:string;body:string}){const user=await requireUser();if(!uuidSchema.safeParse(input.productId).success) return {ok:false as const,message:'Invalid product'};const delivered=await query<{order_id:string}>(`SELECT DISTINCT oi.order_id FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=$1 AND o.user_id=$2 AND o.fulfilment_state='DELIVERED' AND o.payment_state IN ('PAID','PARTIALLY_REFUNDED','REFUNDED') LIMIT 1`,[input.productId,user.id]);if(!delivered[0])return {ok:false as const,message:'Reviews are available after a delivered purchase.'};try{await query(`INSERT INTO reviews(product_id,user_id,order_id,rating,title,body,verified_purchase,status) VALUES($1,$2,$3,$4,$5,$6,true,'PENDING')`,[input.productId,user.id,delivered[0].order_id,input.rating,input.title||null,input.body||null]);return {ok:true as const,message:'Review submitted for moderation.'}}catch{return {ok:false as const,message:'You have already reviewed this purchase.'}}}

export type RecentReviewRow = { id: string; rating: number; title: string | null; body: string | null; verified_purchase: boolean; full_name: string; product_name: string; product_slug: string };
export async function recentApprovedReviews(limit = 3) { return query<RecentReviewRow>(`SELECT r.id, r.rating, r.title, r.body, r.verified_purchase, u.full_name, p.name AS product_name, p.slug AS product_slug FROM reviews r JOIN users u ON u.id = r.user_id JOIN products p ON p.id = r.product_id WHERE r.status = 'APPROVED' ORDER BY r.created_at DESC LIMIT $1`, [limit]); }
