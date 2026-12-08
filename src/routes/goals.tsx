import { createFileRoute } from "@tanstack/react-router";
import { AlertCircle, Flag, PiggyBank, Plus, RefreshCw, Target } from "lucide-react";
import { useMemo, useState } from "react";

import { GoalCard } from "@/components/fintrack/goal-card";
import { DeleteGoalDialog, GoalDetailDialog, GoalDialog } from "@/components/fintrack/goal-dialog";
import { PageHeader, SectionCard } from "@/components/fintrack/page-header";
import { EmptyState } from "@/components/fintrack/states";
import { SummaryCard } from "@/components/fintrack/summary-card";
import { useGoals, usePreferences } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { calculateGoalSummary, formatMoney, type Goal } from "@/lib/finance";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/goals")({
  head: () =>
    pageHead(
      "Savings Goals",
      "Create savings goals and follow your progress towards each target in FinTrack.",
    ),
  component: GoalsPage,
});

function GoalsPage() {
  const { currency } = usePreferences();
  const { goals, isLoading, error, refetch } = useGoals();

  const [createOpen, setCreateOpen] = useState(false);
  const [viewingGoal, setViewingGoal] = useState<Goal | null>(null);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [deletingGoal, setDeletingGoal] = useState<Goal | null>(null);

  const summary = useMemo(() => calculateGoalSummary(goals), [goals]);
  const formatActive = (value: number) => formatMoney(value, currency);

  return (
    <>
      <PageHeader
        title="Savings Goals"
        description={`Set targets and manually track your saved progress (${currency}).`}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus />
            Add Goal
          </Button>
        }
      />

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <p>{error}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            className="shrink-0"
          >
            <RefreshCw />
            Try again
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="rounded-lg border bg-card p-5 shadow-card">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-4 h-7 w-32" />
              <Skeleton className="mt-3 h-3 w-28" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <SummaryCard
            title={`Total saved (${currency})`}
            value={formatActive(summary.totalSaved)}
            icon={PiggyBank}
            hint={`Across ${goals.length} ${goals.length === 1 ? "goal" : "goals"}`}
          />
          <SummaryCard
            title={`Total target (${currency})`}
            value={formatActive(summary.totalTarget)}
            icon={Flag}
            hint={
              goals.length === 0
                ? "Add a goal to set a target"
                : `${formatActive(summary.totalRemaining)} to go`
            }
          />
          <SummaryCard
            title="Overall progress"
            value={`${summary.overallPercent}%`}
            icon={Target}
            hint={
              summary.completedCount > 0
                ? `${summary.completedCount} of ${goals.length} reached`
                : "Saved against all targets"
            }
          />
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 2 }).map((_, index) => (
            <div key={index} className="rounded-lg border bg-card p-5 shadow-card">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="mt-4 h-2 w-full" />
              <Skeleton className="mt-4 h-4 w-32" />
            </div>
          ))}
        </div>
      ) : goals.length === 0 ? (
        <SectionCard contentClassName="p-0">
          <EmptyState
            icon={Target}
            title="No savings goals yet"
            description="Create a savings goal with a target amount and target date to track your progress."
            action={
              <Button onClick={() => setCreateOpen(true)}>
                <Plus />
                Add your first goal
              </Button>
            }
          />
        </SectionCard>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {goals.map((goal) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              currency={currency}
              onView={setViewingGoal}
              onEdit={setEditingGoal}
              onDelete={setDeletingGoal}
            />
          ))}
        </div>
      )}

      <GoalDialog open={createOpen} onOpenChange={setCreateOpen} />

      <GoalDialog
        open={editingGoal !== null}
        onOpenChange={(open) => !open && setEditingGoal(null)}
        goal={editingGoal}
      />

      <GoalDetailDialog
        goal={viewingGoal}
        open={viewingGoal !== null}
        onOpenChange={(open) => !open && setViewingGoal(null)}
        onEdit={(goal) => setEditingGoal(goal)}
        onDelete={(goal) => setDeletingGoal(goal)}
      />

      <DeleteGoalDialog
        goal={deletingGoal}
        open={deletingGoal !== null}
        onOpenChange={(open) => !open && setDeletingGoal(null)}
      />
    </>
  );
}
