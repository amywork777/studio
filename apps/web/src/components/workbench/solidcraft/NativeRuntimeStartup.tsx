import type { EnvironmentId } from "@t3tools/contracts";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEngineeringSurfaces } from "../studioInterface";
import { useNativeRuntimePrewarm } from "./useNativeRuntimePrewarm";

/** Root service: homepage and restored chats start the kernel as soon as authentication completes. */
export function NativeRuntimeStartup({ authenticated }: { readonly authenticated: boolean }) {
  const environmentId = usePrimaryEnvironmentId();
  const engineering = useEngineeringSurfaces();
  if (!authenticated || !engineering || environmentId === null) return null;
  return <PrepareNativeRuntime environmentId={environmentId} />;
}

function PrepareNativeRuntime({ environmentId }: { readonly environmentId: EnvironmentId }) {
  // Environment-wide assets need no thread or project and grant no source-editing capability.
  useNativeRuntimePrewarm(environmentId, null, true);
  return null;
}
