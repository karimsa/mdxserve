# Write a code interface as an OpenAPI spec

A code interface is the public methods of services (classes, traits, protocols) in any language.
Write it as one OpenAPI 3.1 YAML file, which `<ApiExplorer interfaceType="code">` shows as
services, methods and signatures: signatures and types only, no logic. The methods are not HTTP
endpoints; OpenAPI is only the notation.

This source:

```rust
pub trait Mailer {
    fn send(&self, to: &str, body: &str) -> Result<(), MailError>;
}

pub struct InviteService {
    mailer: Box<dyn Mailer>,
}

impl InviteService {
    /// Invites someone to a team.
    pub async fn invite(&self, team_id: u64, email: &str, role: Option<Role>) -> Result<Invite, InviteError> { /* … */ }
    pub fn list(&self, team_id: u64, cursor: Option<String>) -> Page<Invite> { /* … */ }
    pub fn revoke(&self, invite_id: u64) -> Result<(), InviteError> { /* … */ }
    pub fn normalize_email(email: &str) -> String { /* … */ }
    fn token(&self) -> String { /* … */ }
}

pub struct Invite { pub id: u64, pub email: String, pub role: Role, pub accepted_at: Option<DateTime<Utc>> }
pub enum Role { Admin, Member }
pub enum InviteError { AlreadyMember, RateLimited { retry_after_secs: u32 } }
pub struct Page<T> { pub items: Vec<T>, pub next_cursor: Option<String> }
pub struct MailError { pub code: String }
```

becomes:

```yaml
openapi: 3.1.0
info: { title: Invites, version: "1" }
tags:
  - { name: Mailer, description: "@trait" }
  - { name: InviteService, description: "@struct" }
paths:
  /Mailer/send:
    post:
      operationId: Mailer.send
      tags: [Mailer]
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [to, body]
              properties:
                to: { type: string }
                body: { type: string }
      responses:
        "204": { description: Nothing }
        default:
          description: Errors
          content:
            application/json:
              schema: { oneOf: [{ $ref: "#/components/schemas/MailError" }] }
  /InviteService/invite:
    post:
      operationId: InviteService.invite
      tags: [InviteService]
      summary: Invites someone to a team.
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [team_id, email]
              properties:
                team_id: { type: integer }
                email: { type: string }
                role: { $ref: "#/components/schemas/Role" }
      responses:
        "200":
          description: Result
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Invite" }
        default:
          description: Errors
          content:
            application/json:
              schema: { oneOf: [{ $ref: "#/components/schemas/InviteError" }] }
  /InviteService/list:
    post:
      operationId: InviteService.list
      tags: [InviteService]
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [team_id]
              properties:
                team_id: { type: integer }
                cursor: { type: string }
      responses:
        "200":
          description: Result
          content:
            application/json:
              schema: { $ref: "#/components/schemas/PageOfInvite" }
  /InviteService/revoke:
    post:
      operationId: InviteService.revoke
      tags: [InviteService]
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [invite_id]
              properties:
                invite_id: { type: integer }
      responses:
        "204": { description: Nothing }
        default:
          description: Errors
          content:
            application/json:
              schema: { oneOf: [{ $ref: "#/components/schemas/InviteError" }] }
  /InviteService/normalize_email:
    post:
      operationId: InviteService.normalize_email
      tags: [InviteService]
      description: "@static"
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [email]
              properties:
                email: { type: string }
      responses:
        "200":
          description: Result
          content:
            application/json:
              schema: { type: string }
components:
  schemas:
    Invite:
      type: object
      required: [id, email, role]
      properties:
        id: { type: integer }
        email: { type: string }
        role: { $ref: "#/components/schemas/Role" }
        accepted_at: { type: string, format: date-time }
    Role: { type: string, enum: [Admin, Member] }
    InviteError:
      oneOf:
        - type: object
          required: [type]
          properties:
            type: { const: AlreadyMember }
        - type: object
          required: [type, retry_after_secs]
          properties:
            type: { const: RateLimited }
            retry_after_secs: { type: integer }
    PageOfInvite:
      type: object
      required: [items]
      properties:
        items: { type: array, items: { $ref: "#/components/schemas/Invite" } }
        next_cursor: { type: string }
    MailError:
      type: object
      required: [code]
      properties:
        code: { type: string }
```

- Public items only: `token` above is private, so it is left out; so are `pub(crate)` in Rust
  and `_names` in Python.
- Names stay exactly as the source spells them. Declare every type the file mentions under
  `components.schemas`.
- Each method is a `post` at `/<Service>/<method>` with `operationId: <Service>.<method>` and
  `tags: [<Service>]`; its parameters are the request body's properties, in the source's order.
- A method that returns nothing has a `204` response with no content.
- Errors are the `default` response's `oneOf`, one `$ref` per error type: from `Result<_, E>`, or
  the exceptions a method raises or documents. No other response.
- A constructor (`new`, `__init__`) is an ordinary operation.
- A generic type is one schema per use, named for it: `Page<Invite>` is `PageOfInvite`.
- An overload is its own operation, with its own `operationId` and path.
- Annotations go on a line of their own in a `description`, never inside a code fence: `@static`
  on an operation; on a tag one of `@class`, `@interface`, `@trait`, `@protocol`, `@abstract`,
  `@struct`. With other text, use a block: `description: |` then the text and the annotation on
  separate lines.
- No `x-` keys: the explorer reads none.

## Show it in the document

```mdx
<ApiExplorer id="invites" interfaceType="code" spec="./invites.yaml" />
```

- Keep the spec beside the document and commit it: the next change is compared with it (the
  default before spec is the file at `HEAD`).
- When the document changes an existing interface and no spec of it is committed yet, also write
  the current interface to its own file and name it: `before="./invites-before.yaml"`.
- Run `mdxserve validate` with a server running (with none it does not read the spec) and fix
  every `api-spec-convention` warning it reports.
