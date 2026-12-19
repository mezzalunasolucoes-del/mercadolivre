// Filtro de dados pessoais (LGPD). A documentação do ML avisa que algumas respostas trazem
// e-mail, telefone e nome do comprador. Nada disso é necessário para os agentes, então
// esses campos saem de toda resposta antes de chegar ao modelo.
const PII_KEYS = new Set([
  "email", "phone", "phones", "secondary_phone", "alternative_phone", "receiver_phone",
  "first_name", "last_name", "receiver_name", "identification", "doc_number",
  "address", "address_line", "receiver_address", "buyer_address", "street_name", "street_number", "zip_code", "billing_info",
]);

export const OCULTO = "[oculto]";

export function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = PII_KEYS.has(k.toLowerCase()) && v !== null && v !== undefined ? OCULTO : sanitize(v);
    }
    return out;
  }
  return value;
}
