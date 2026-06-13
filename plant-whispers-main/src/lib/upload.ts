import { supabase } from "@/integrations/supabase/client";

export async function uploadPlantPhoto(file: File, userId: string): Promise<string> {
  console.log("UPLOAD START");

  const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { data, error } = await supabase.storage
    .from("plant-photos")
    .upload(path, file);

  console.log("UPLOAD RESULT:", { data, error });

  if (error) throw error;

  const { data: urlData } = supabase.storage
    .from("plant-photos")
    .getPublicUrl(path);

  return urlData.publicUrl;
}