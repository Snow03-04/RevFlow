"use client";

import { Sparkles } from "lucide-react";
import { DeviceSwitch } from "./private-figures-toggle";
import { celebrationPreview, setCelebrationPreview, subscribeCelebrationPreview } from "@/lib/appearance";

/**
 * Puts, on this device's live globe, the button that plays the milestone celebrations on demand.
 * The settings page only renders it for administrators, and the globe only honours it for them.
 */
export function CelebrationPreviewToggle() {
  return (
    <DeviceSwitch
      title="Preview das celebrações no globo"
      description="Mostra no globo ao vivo um botão para tocar as cenas dos 5 000, 10 000 e 20 000 quando quiseres, para as mostrares a alguém. Não mexe em dados: a faturação verdadeira fica como está. Abre ou recarrega o globo depois de ligar."
      icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
      read={celebrationPreview}
      write={setCelebrationPreview}
      subscribe={subscribeCelebrationPreview}
    />
  );
}
