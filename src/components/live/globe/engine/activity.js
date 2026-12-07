import { summarizeGlobeActivity } from "@/lib/live/globe-activity";

export function paintGlobeActivity(root, { stores, failed, replaying, privateNumbers, now = Date.now() }) {
  const panel = root.querySelector("#live-activity");
  panel.hidden = !!replaying || !!privateNumbers;
  const total = summarizeGlobeActivity(stores, now);
  const status = !stores ? (failed ? "indisponível" : "a consultar") : failed ? "última leitura" : total.partial ? "parcial" : "10 min";
  root.querySelector("#live-activity-status").textContent = status;
  panel.classList.toggle("partial", failed || total.partial);
  for (const key of ["carts", "checkouts", "purchases"]) {
    root.querySelector(`#live-${key}`).textContent = privateNumbers || replaying ? "" : total[key] == null ? "—" : total[key].toLocaleString("pt-PT");
  }
  panel.title = privateNumbers || replaying ? "" : "Todas as lojas · atividade nos últimos 10 minutos"
    + (total.partial ? " · dados incompletos; os valores somam apenas as leituras disponíveis" : "")
    + (total.readAt ? ` · leitura mais antiga às ${new Date(total.readAt).toLocaleTimeString("pt-PT")}` : "");
}
