'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { query } from '@/lib/db';
import { uuidSchema } from '@/lib/validation';
import { requireUser } from '@/server/session';

export async function addWishlistAction(formData: FormData) {
  const user=await requireUser(); const parsed=uuidSchema.safeParse(String(formData.get('productId')??'')); if(!parsed.success) return;
  await query(`INSERT INTO wishlist_items(user_id,product_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[user.id,parsed.data]);
  revalidatePath('/account'); revalidatePath('/account/wishlist');
}
export async function removeWishlistAction(formData: FormData){const user=await requireUser();const parsed=uuidSchema.safeParse(String(formData.get('productId')??''));if(!parsed.success)return;await query(`DELETE FROM wishlist_items WHERE user_id=$1 AND product_id=$2`,[user.id,parsed.data]);revalidatePath('/account');revalidatePath('/account/wishlist');}
export async function addWishlistAndReturn(formData: FormData){await addWishlistAction(formData);const next=String(formData.get('next')??'/account/wishlist');redirect(next.startsWith('/')&&!next.startsWith('//')&&!next.startsWith('/\\')?next:'/account/wishlist');}
