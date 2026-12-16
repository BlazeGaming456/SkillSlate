const DEFAULT_LATEX_COMPILER_URL =
  "https://latex-compiler-backend.onrender.com/compile";

export function getLatexCompilerUrl() {
  return (
    process.env.LATEX_COMPILER_URL ||
    process.env.NEXT_PUBLIC_LATEX_COMPILER_URL ||
    DEFAULT_LATEX_COMPILER_URL
  );
}

/**
 * Compiles LaTeX source into a PDF ArrayBuffer via the configured compiler service.
 */
export async function compileLatexToPdf(code, compiler = "pdflatex", signal) {
  const compilerUrl = getLatexCompilerUrl();
  const res = await fetch(compilerUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, compiler }),
    signal,
  });

  const contentType = res.headers.get("content-type") || "";
  if (!res.ok || !contentType.toLowerCase().includes("application/pdf")) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      errText || `LaTeX compiler returned status ${res.status} (${contentType})`
    );
  }

  return await res.arrayBuffer();
}
