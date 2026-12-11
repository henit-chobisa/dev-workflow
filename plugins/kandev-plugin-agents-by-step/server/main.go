// Command kandev-plugin-agents-by-step: a panel listing a task's agents by
// workflow step. Everything happens in the browser (ui/bundle.js); this process only
// satisfies Kandev's plugin runtime, which every plugin needs.
package main

import (
	"log"

	"github.com/kdlbs/kandev/pluginsdk"
)

type agentsPlugin struct {
	pluginsdk.UnimplementedPlugin
}

var _ pluginsdk.Plugin = (*agentsPlugin)(nil)

func main() {
	log.Printf("agents-by-step: ready")
	pluginsdk.Serve(&agentsPlugin{})
}
