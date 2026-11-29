-- Wishlist Sommelier, Lua backend.
--
-- The store page cannot reach third-party sites (the store's security policy
-- blocks them), so every call to Augmented Steam goes through here. The Steam
-- data itself is read by the webkit side, with the store's own access token.

local logger     = require("logger")
local millennium = require("millennium")

require("rpc")

local function on_load()
    logger:info("Wishlist Sommelier loaded, Millennium " .. millennium.version())
    millennium.ready()
end

local function on_unload()
    logger:info("Wishlist Sommelier unloaded")
end

return {
    on_load = on_load,
    on_unload = on_unload,
}
