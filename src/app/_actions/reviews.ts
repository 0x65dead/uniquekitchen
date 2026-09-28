'use server';
import { revalidatePath } from 'next/cache';
import { createProductReview } from '@/server/reviews';
import { uuidSchema } from '@/lib/validation';
export async function submitReviewAction(formData:FormData){const productId=String(formData.get('productId')??'');const rating=Math.max(1,Math.min(5,Number(formData.get('rating')??0)));const title=String(formData.get('title')??'').trim().slice(0,120);const body=String(formData.get('body')??'').trim().slice(0,2000);if(!uuidSchema.safeParse(productId).success||!Number.isInteger(rating))return;const result=await createProductReview({productId,rating,title,body});revalidatePath('/shop');return result;}
