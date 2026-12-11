# Keep Mac awake

A Kandev plugin: a cup button in the board top bar. On (the default), it runs `caffeinate -i -s -w <plugin pid>` so the Mac does not sleep while Kandev runs. Off: the file `~/.kandev/keep-awake/off` exists and caffeinate is stopped.
