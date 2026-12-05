# A code interface is written as an OpenAPI spec, by convention

The API explorer also shows code interfaces: the public methods of a service and their types. We
did not add a second spec format for them. An agent writes the interface as an ordinary OpenAPI
3.1 file by a convention (one `POST /Service/method` operation per method, the parameters as the
request body, the return value as the `200` response, each error as an alternative of the
`default` response), and the document says `interfaceType="code"` so the explorer draws methods
instead of HTTP requests. The server already reads OpenAPI, so no parser is added, any language
works because the agent does the reading, and nothing has to be compiled or run.

## Considered options

- **Reading source files.** No drift and a free before spec, but it needs a reader per language.
  Getting types reliably means compiling or importing the project, which every project does its
  own way.
- **Existing generators.** Checked for TypeScript, Python and Rust on 2026-12-04: well-supported
  tools exist for HTTP routes and for types alone, and none turns a plain class, trait or function
  into OpenAPI.
- **TypeScript declaration files.** In an eval on the same day (4 Rust and 2 Python sources, 170
  facts, one Opus 5.5 run each), `.d.ts` and OpenAPI were equally accurate (168 and 169 facts
  right). `.d.ts` output was about a quarter of the size and took under half the time. It was
  still not chosen: it needs a TypeScript parser on the server and a second reader into the
  model.
- **A format of our own.** Rejected first: teaching an agent a new format costs more context than
  a convention on top of a standard it already knows.

## Consequences

- The convention is taught by a skill, and `mdxserve validate` warns when a `code` spec breaks it.
  A spec is the agent's transcription: nothing checks it against the code.
- OpenAPI has no generics or overloads. `Page<Invoice>` is written as a type named for the use,
  and overloads are separate operations.
- No custom `x-` keys. What OpenAPI cannot say is an annotation line in a description
  (`@static`, `@trait`), which other tools show as text.
- A code spec is several times longer than the interface it describes.
