/**
 * ¿LA CUENTA DE SAVINGS ES LA MISMA QUE LA DEL RESTO DE BIVELIO? — un interruptor, APAGADO por defecto.
 *
 * Hoy sí: Savings y Privacy usan el mismo proyecto de Supabase, y la web lo
 * promete en cuatro sitios (claves en `LAS_PROMESAS`, cuenta-compartida.test.ts):
 *   · la entradilla de la entrada    `auth.loginSubtitle`  («Una sola cuenta para UnTwice, BiVelio Shield y Privacy»);
 *   · el cruce del alta a la entrada `auth.alreadyHaveAccount` («¿Ya tienes cuenta de UnTwice, BiVelio Shield o Privacy?»);
 *   · la entradilla de Cuenta        `dashboard.account.intro`;
 *   · la nota «Personal» del plan    `dashboard.accountPlanStrip.personalNote`.
 * Eran cinco: la entradilla del alta (`auth.signupSubtitle`) decía «Una cuenta
 * BiVelio para toda la suite», y desde #634 es una sola frase sin la suite.
 * El día que las cuentas se separen (Privacy en su propio proyecto, o Savings
 * en el suyo) esas frases pasan a ser falsas: quien siga el consejo e intente
 * entrar con la cuenta de Privacy no podrá.
 *
 * `BVSALA_CUENTA_PROPIA=1` las quita: la entradilla de la entrada, el cruce
 * del alta y la nota «Personal» pasan a su variante (`…SinSuite`,
 * `alreadyHaveAccountPlain`: lo mismo sin la suite), y la entradilla de
 * Cuenta no se pinta. Un test
 * busca la suite y Shield en todos los mensajes para que no se escape una
 * quinta. Se enciende EL MISMO DÍA que se separan
 * las cuentas, no antes. Vacía o con cualquier otro valor (hoy) = como siempre.
 * Solo la leen componentes de servidor (no es `NEXT_PUBLIC_`).
 */
export const VAR_CUENTA_PROPIA = "BVSALA_CUENTA_PROPIA";

export function cuentaCompartidaConLaSuite(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return env[VAR_CUENTA_PROPIA]?.trim() !== "1";
}
