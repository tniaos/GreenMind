import { Buffer } from "node:buffer";
import type { PlantDiagnosis } from "@/lib/plants.functions";

const diagnosisJsonSchema = {
  type: "object",
  properties: {
    species_guess: { type: "string" },
    health_status: {
      type: "string",
      enum: ["healthy", "mild_issue", "serious_issue"],
    },
    summary: { type: "string" },
    detected_issues: {
      type: "array",
      items: {
        type: "object",
        properties: {
          issue: { type: "string" },
          confidence: {
            type: "string",
            enum: ["low", "medium", "high"],
          },
          evidence: { type: "string" },
        },
        required: ["issue", "confidence", "evidence"],
      },
    },
    care_plan: {
      type: "array",
      items: {
        type: "object",
        properties: {
          action: { type: "string" },
          frequency: { type: "string" },
          priority: {
            type: "string",
            enum: ["low", "medium", "high"],
          },
          due_in_days: {
            type: "integer",
            minimum: 0,
            maximum: 60,
          },
        },
        required: ["action", "frequency", "priority", "due_in_days"],
      },
    },
  },
  required: [
    "species_guess",
    "health_status",
    "summary",
    "detected_issues",
    "care_plan",
  ],
};

type DiagnoseWithGeminiInput = {
  imageUrl: string;
  systemPrompt: string;
  userText: string;
};

function assertSupabasePlantPhotoUrl(imageUrl: string) {
  const supabaseUrl = process.env.SUPABASE_URL;
  if (!supabaseUrl) throw new Error("SUPABASE_URL no configurado");

  const image = new URL(imageUrl);
  const allowedOrigin = new URL(supabaseUrl).origin;
  const allowedPath = "/storage/v1/object/public/plant-photos/";

  if (image.origin !== allowedOrigin || !image.pathname.startsWith(allowedPath)) {
    throw new Error("URL de imagen no permitida");
  }
}

export async function diagnoseWithGemini({
  imageUrl,
  systemPrompt,
  userText,
}: DiagnoseWithGeminiInput): Promise<PlantDiagnosis> {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";

  if (!apiKey) throw new Error("GEMINI_API_KEY no configurado");

  assertSupabasePlantPhotoUrl(imageUrl);

  const imageResponse = await fetch(imageUrl);
  if (!imageResponse.ok) throw new Error("No se pudo descargar la imagen");

  const mimeType =
    imageResponse.headers.get("content-type")?.split(";")[0] || "image/jpeg";
  if (!mimeType.startsWith("image/")) {
    throw new Error("El archivo recibido no es una imagen");
  }

  const imageBytes = await imageResponse.arrayBuffer();
  if (imageBytes.byteLength > 10 * 1024 * 1024) {
    throw new Error("La imagen supera el limite de 10 MB");
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            role: "user",
            parts: [
              { text: userText },
              {
                inlineData: {
                  mimeType,
                  data: Buffer.from(imageBytes).toString("base64"),
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
          responseJsonSchema: diagnosisJsonSchema,
        },
      }),
    },
  );

  if (!response.ok) {
    const details = await response.text();
    console.error("Gemini API error", response.status, details);

    if (response.status === 429) {
      throw new Error("Demasiadas solicitudes. Intenta de nuevo en unos segundos.");
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error("La clave de Gemini no es valida o no tiene acceso.");
    }
    throw new Error("Fallo el analisis con Gemini");
  }

  const payload = (await response.json()) as any;
  const raw = payload.candidates?.[0]?.content?.parts?.find(
    (part: any) => typeof part.text === "string",
  )?.text;

  if (!raw) throw new Error("Gemini no devolvio un diagnostico valido");

  return JSON.parse(raw) as PlantDiagnosis;
}