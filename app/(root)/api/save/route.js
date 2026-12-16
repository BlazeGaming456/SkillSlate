//Here, we handle saving a resume with LaTeX code and user data.
//This is used in ResumeForm.jsx

import prisma from "@/lib/db";
import { getToken } from "next-auth/jwt";

export async function POST(request) {
  try {
    const body = await request.json();
    const token = await getToken({ req: request }).catch(() => null);
    const email = token?.email || body.userId;

    if (!email) {
      return Response.json(
        { success: false, error: "Unauthorized: user email is required" },
        { status: 401 }
      );
    }

    if (!body.latexCode || typeof body.latexCode !== "string") {
      return Response.json(
        { success: false, error: "Missing LaTeX code to save" },
        { status: 400 }
      );
    }

    let resume;
    if (body.id) {
      const existing = await prisma.resume.findUnique({
        where: { id: body.id },
      });

      if (existing && (!existing.userId || existing.userId === email)) {
        resume = await prisma.resume.update({
          where: { id: body.id },
          data: {
            latexCode: body.latexCode,
            userId: email,
            name: body.name,
            data: body.data,
          },
        });
      }
    }

    if (!resume) {
      resume = await prisma.resume.create({
        data: {
          latexCode: body.latexCode,
          userId: email,
          name: body.name,
          data: body.data,
        },
      });
    }

    return Response.json({ success: true, resume, email }, { status: 200 });
  } catch (error) {
    console.error("SAVE ERROR:", error);
    return Response.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
