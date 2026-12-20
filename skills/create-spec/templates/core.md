# <title>
<date> · <repo> @ <base sha> · branch <branch> · stacks on <branch or "main">

## Summary
Today: <what a user can and cannot do now, 1-2 lines>
After this PR: <what a user can do, 2-4 lines>
Limits: <what this PR leaves out that a user might expect, 1-2 lines>

## 1. What exists today
### Facts
F1. <a fact the design rests on, with the module or function that shows it; no file:line>

## 2. What to build
### Task Sequence
T1  <name> — <one line: what works for a user after it>

### Locked
L1. <decision, in the owner's words> (owner, <date>)
Out of scope: <item>, <item>

### Interfaces
- <route | table | column | function | event | CLI flag>: <shape in one line> (T<n>) (needs: L<n> | E<n>)
  sample: <one response payload line, for a new response only>

## 3. How to prove it
### System cases
| id | who | does | sees | settled by |
|---|---|---|---|---|
| E1 | <a real person or caller> | <an action on the real server> | <what they see, and what is left saved> | code · probe · Lead · owner |
