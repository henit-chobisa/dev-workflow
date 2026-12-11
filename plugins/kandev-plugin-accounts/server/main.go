// Command kandev-plugin-accounts is the backend of the Claude accounts popup:
// per-account 5-hour and weekly usage, a hand switch, and an automatic switch
// when the active account hits its limit.
package main

import "github.com/kdlbs/kandev/pluginsdk"

func main() {
	pluginsdk.Serve(&accountsPlugin{})
}
