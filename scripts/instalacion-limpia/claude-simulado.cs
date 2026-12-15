// Un claude.exe de mentira para agente.mjs: un .exe de verdad (bvsala solo lanza
// .exe en Windows) que manda una petición a ANTHROPIC_BASE_URL y dice qué
// argumentos recibió. Sin claves. Lo compila Add-Type (C# 5, Windows PowerShell).
using System;
using System.Net;
using System.Text;

public static class ClaudeSimulado
{
    public static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        using (var web = new WebClient())
        {
            web.Headers["content-type"] = "application/json";
            web.Headers["x-api-key"] = "prueba";
            web.Headers["anthropic-version"] = "2023-06-01";
            var url = Environment.GetEnvironmentVariable("ANTHROPIC_BASE_URL") + "/v1/messages";
            var cuerpo = "{\"model\":\"claude-opus-5-5\",\"max_tokens\":9,\"messages\":[{\"role\":\"user\",\"content\":\"Hi\"}]}";
            var respuesta = web.UploadString(url, cuerpo);
            var texto = respuesta.Contains("\"text\":\"hola\"") ? "hola" : respuesta;
            Console.WriteLine("claude simulado: [" + string.Join("][", args) + "] → " + texto);
        }
        return 0;
    }
}
