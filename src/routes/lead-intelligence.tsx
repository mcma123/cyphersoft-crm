import { Navigate, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/lead-intelligence")({
  component: () => <Navigate to="/lead-intelligence/google-analytics" replace />,
});
