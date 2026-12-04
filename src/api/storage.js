import { supabase } from "@/lib/supabase";
import { asReadableError } from '@/api/refusal';

export async function uploadPostImage({ file, clientId }) {
    const fileExt = file.name.split(".").pop();
    const fileName = `${crypto.randomUUID()}.${fileExt}`;
    const filePath = `${clientId}/${fileName}`;

    const { error } = await supabase.storage
        .from("post-media")
        .upload(filePath, file, { upsert: false });

    if (error) throw asReadableError(error);

    const { data } = supabase.storage
        .from("post-media")
        .getPublicUrl(filePath);

    // Storage usage is tracked by the storage.objects trigger, not here.
    return data.publicUrl;
}
