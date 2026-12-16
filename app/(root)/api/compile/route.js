import { NextResponse } from "next/server";
import { compileLatexToPdf } from "@/lib/latex-compiler";

export async function POST(request) {
  try {
    const { code, compiler = "pdflatex" } = await request.json();

    if (!code || typeof code !== "string") {
      return NextResponse.json(
        { error: "Missing or invalid LaTeX code" },
        { status: 400 }
      );
    }

    const pdfBuffer = await compileLatexToPdf(code, compiler, request.signal);

    return new Response(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("LaTeX compile proxy error:", error);
    return NextResponse.json(
      { error: error.message || "PDF compilation failed" },
      { status: 500 }
    );
  }
}
