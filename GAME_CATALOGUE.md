# FAMILY PLAY — 50 Game Catalogue

The TV library currently contains all 50 entries. A catalogue entry is not considered a completed game until its dedicated module implements real mechanics and passes its acceptance tests.

| # | Game | Category | Primary input |
|---:|---|---|---|
| 01 | Dance Battle | Motion & Dance | Camera |
| 02 | Freeze Challenge | Motion & Dance | Camera |
| 03 | Pose Master | Motion & Dance | Camera |
| 04 | Rhythm Hero | Motion & Dance | Camera |
| 05 | Crazy Dance | Motion & Dance | Camera |
| 06 | Human Dodge | Body Motion & Reflex | Camera |
| 07 | Body Ninja | Body Motion & Reflex | Camera |
| 08 | Jump Master | Body Motion & Reflex | Camera |
| 09 | Left or Right | Body Motion & Reflex | Camera |
| 10 | Reaction Rush | Body Motion & Reflex | Camera |
| 11 | Memory Rush | Brain & Memory | Touch |
| 12 | Brain Battle | Brain & Memory | Touch |
| 13 | Number Master | Brain & Memory | Touch |
| 14 | Pattern Detective | Brain & Memory | Touch |
| 15 | Mystery Box | Brain & Memory | Touch |
| 16 | Family Quiz | Family Party | Touch |
| 17 | Guess My Action | Family Party | Camera |
| 18 | Who Am I? | Family Party | Touch |
| 19 | Truth or Challenge | Family Party | Touch |
| 20 | Fast Answer | Family Party | Touch |
| 21 | Draw & Guess | Drawing & Creativity | Drawing |
| 22 | Speed Painter | Drawing & Creativity | Drawing |
| 23 | Color Master | Drawing & Creativity | Touch |
| 24 | Pixel Artist | Drawing & Creativity | Touch |
| 25 | Build a Monster | Drawing & Creativity | Touch |
| 26 | Balloon Battle | Multiplayer Competition | Touch |
| 27 | Treasure Race | Multiplayer Competition | Touch |
| 28 | Color Territory | Multiplayer Competition | Touch |
| 29 | Speed Sorting | Multiplayer Competition | Touch |
| 30 | Team Challenge | Multiplayer Competition | Mixed |
| 31 | Rescue Mission | Cooperative | Mixed |
| 32 | Magic Bridge | Cooperative | Touch |
| 33 | Puzzle Partners | Cooperative | Touch |
| 34 | Space Crew | Cooperative | Mixed |
| 35 | The Lost Treasure | Cooperative | Touch |
| 36 | Fruit Catcher | Arcade | Touch |
| 37 | Bubble Pop | Arcade | Touch |
| 38 | Flappy Family | Arcade | Touch |
| 39 | Stack Tower | Arcade | Touch |
| 40 | Crazy Fishing | Arcade | Touch |
| 41 | AI Game Master | AI Powered | AI |
| 42 | AI Mystery | AI Powered | AI |
| 43 | AI Story Quest | AI Powered | AI |
| 44 | AI Quiz Generator | AI Powered | AI |
| 45 | AI Challenge Creator | AI Powered | AI |
| 46 | Emoji Reaction | Funny & Social | Camera |
| 47 | Animal Mimic | Funny & Social | Camera |
| 48 | Voice Detective | Funny & Social | Audio |
| 49 | Copy My Move | Funny & Social | Camera |
| 50 | Family Showdown | Funny & Social | Mixed |

## Module acceptance rule

A game is "playable" only when it has:
- A distinct game loop and rules
- Its own state machine
- Validated input handling
- Score and win/lose conditions
- Pause/restart/exit handling
- Unit tests for scoring and state transitions
- Multiplayer tests when multiplayer is advertised

The first vertical slice implements a minimal Dance Battle prototype.