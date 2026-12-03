export async function request(path, options = {}) {
  const { body, ...rest } = options;
  const response = await fetch(path, {
    ...rest,
    headers: {
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(
      data?.message || (response.status === 409
        ? "Otra pestaña cambió los solos. Tu copia local se conserva. Vuelve a abrir la canción para comparar las versiones."
        : "No pudimos completar la operación. Comprueba la conexión con RePiano."),
    );
    error.status = response.status;
    error.campos = data?.campos || {};
    throw error;
  }
  return data;
}
let catalogPromise;
export function catalogos() {
  if (!catalogPromise)
    catalogPromise = request("/api/catalogos").catch((error) => {
      catalogPromise = null;
      throw error;
    });
  return catalogPromise;
}
