import GObject from 'gi://GObject';

/** `base` if no GType of that name exists in this process, else the first free `base_N`.
 *  Registering a taken GTypeName throws, so this lets several bundles of these widgets
 *  coexist in one process (e.g. two extensions' prefs in org.gnome.Shell.Extensions). */
export function freeTypeName(base: string): string {
  let name = base;
  for (let i = 2; GObject.type_from_name(name) !== null; i++) name = `${base}_${i}`;
  return name;
}
