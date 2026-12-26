import type { EnvironmentId } from "@t3tools/contracts";
import { useServerConfigs } from "~/state/entities";

/** Whether SolidCraft is on the environment's computer; null until its server has said. */
export function useSolidCraft(environmentId: EnvironmentId): boolean | null {
  const config = useServerConfigs().get(environmentId);
  return config === undefined ? null : config.solidcraft === true;
}
