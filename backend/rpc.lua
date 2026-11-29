-- Functions the webkit side can call as `backend.<name>(...)`.

local logger = require("logger")

---@ffi
--- Round trip check between the store page and the backend.
---@return string
function ping()
    logger:info("ping from the store page")
    return "pong"
end
