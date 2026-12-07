// Sustituto local del macro actionFields de la edición de Muse:
// devuelve, para cada acción y campo, los atributos HTML del campo
// (solo el name hace falta fuera del SDK).

type FieldAttrs = { name: string };

const actionProxy = new Proxy<Record<string, FieldAttrs>>(
  {},
  {
    get: (_target, prop) => ({ name: String(prop) }),
  },
);

export function actionFields<T>(): Record<string, Record<string, FieldAttrs>> {
  void (0 as unknown as T);
  return new Proxy(
    {},
    {
      get: () => actionProxy,
    },
  ) as Record<string, Record<string, FieldAttrs>>;
}
