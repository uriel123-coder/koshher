import { NextRequest, NextResponse } from "next/server";
import { runKosherSearch } from "@/lib/sources";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim() || "";

  if (!query) {
    return NextResponse.json(
      {
        error: "Falta el parámetro q",
        message: "Envía ?q=producto o marca",
      },
      { status: 400 },
    );
  }

  if (query.length > 120) {
    return NextResponse.json(
      {
        error: "Consulta demasiado larga",
        message: "Usa máximo 120 caracteres.",
      },
      { status: 400 },
    );
  }

  try {
    const result = await runKosherSearch(query);
    return NextResponse.json(result, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: "search_failed",
        message:
          error instanceof Error
            ? error.message
            : "No se pudo completar la investigación.",
      },
      { status: 500 },
    );
  }
}
