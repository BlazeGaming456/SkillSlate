//Here, we handle resume retrieval and deletion, including PDF generation from LaTeX code.

import prisma from "@/lib/db";
import { compileLatexToPdf } from "@/lib/latex-compiler";
import { NextResponse } from "next/server";

//Function to retrieve a resume by ID when we click on a resume in the Dashboard
export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const resume = await prisma.resume.findUnique({
      where: { id },
    });

    if (!resume) {
      return NextResponse.json({ error: "Resume not found" }, { status: 404 });
    }

    // Check if this is a PDF request
    const url = new URL(req.url);
    if (url.searchParams.get("format") === "pdf") {
      try {
        const buffer = await compileLatexToPdf(resume.latexCode, "pdflatex");
        const isDownload = url.searchParams.get("download") === "1";
        const safeName = (resume.name || "resume")
          .replace(/[^a-zA-Z0-9._-]/g, "_")
          .replace(/^_+|_+$/g, "") || "resume";

        return new Response(buffer, {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `${isDownload ? "attachment" : "inline"}; filename="${safeName}.pdf"`,
            "Cache-Control": "no-store",
          },
        });
      } catch (err) {
        console.error("LaTeX Compile Error:\n", err);
        return NextResponse.json(
          { error: err.message || "PDF generation failed" },
          { status: 500 }
        );
      }
    }

    return NextResponse.json(resume);
  } catch (error) {
    console.error("GET /api/resume/[id] error:", error);
    return NextResponse.json(
      { error: error.message || "Server error" },
      { status: 500 }
    );
  }
}

//Function to delete the specified resume on the dashboard
export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const resume = await prisma.resume.findUnique({
      where: { id },
    });

    if (!resume) {
      return NextResponse.json({ error: "Resume not found" }, { status: 404 });
    }

    await prisma.resume.delete({
      where: { id },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
