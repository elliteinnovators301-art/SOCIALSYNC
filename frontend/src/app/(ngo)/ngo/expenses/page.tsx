import type { Metadata } from "next";
import { ExpenseManagement } from "@/features/ngo/components/ExpenseManagement";

export const metadata: Metadata = { title: "Expense Management" };
export default function NgoExpensesPage() {
  return <ExpenseManagement />;
}
