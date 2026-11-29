# Diagrams

Each kind of diagram a reader meets, a broken one and a refused one. Tap a diagram, then its
full screen button.

```mermaid title="Left to right (top-down when folded)"
flowchart LR
  Phone --> Tailnet --> Server
  Server --> Docs[(Documents)]
  Server -->|doc-changed| Phone
```

```mermaid
sequenceDiagram
  participant App
  participant Server
  App->>Server: getDocument
  Server-->>App: tree
  Note over App: draws each block
```

```mermaid title="Entities"
erDiagram
  SERVER ||--o{ ROOT : mounts
  ROOT ||--o{ DOCUMENT : holds
  DOCUMENT {
    string path
    int version
  }
```

```mermaid
flowchart TD
  accTitle: Release steps
  accDescr: A branch, a pull request, a tag and a publish
  Branch --> PR --> Tag --> Publish
```

```mermaid title="Broken on purpose"
flowchart LR
  A -->
```

```mermaid
pie title Refused on purpose
  "Yes" : 3
  "No" : 1
```
