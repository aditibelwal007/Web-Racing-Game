import { createFileRoute } from "@tanstack/react-router";
import VelocityRush from "@/components/VelocityRush";

export const Route = createFileRoute("/")({
  component: Index,
});

function Index() {
  return <VelocityRush />;
}
