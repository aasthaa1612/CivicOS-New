import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";

export const metadata = { title: "Tasks" };

/** Work orders are listed with complaints in Work; field workers see theirs in My work. Task pages (/tasks/:id) remain. */
export default async function TasksPage() {
    const session = await requireSession();
    redirect(session.role === "field_worker" ? "/employee" : "/work?type=task");
}
