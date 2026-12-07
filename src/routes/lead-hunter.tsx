import { Navigate, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/lead-hunter")({
  component: () => <Navigate to="/lead-hunter/b2b-lead-finder" replace />,
});
