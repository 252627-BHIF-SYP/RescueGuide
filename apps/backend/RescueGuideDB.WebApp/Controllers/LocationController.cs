
using Microsoft.AspNetCore.Mvc;
using RescueGuideDB.Core.Entities;
using RescueGuideDB.Core.Entities.DTOs;
using RescueGuideDB.Persistence;
using Microsoft.EntityFrameworkCore;
using WebApplication1.Services;

namespace WebApplication1.Controllers;

[ApiController]
[Route("api/[controller]")]
public class LocationController : ControllerBase
{
    private readonly ApplicationDbContext _context;
    private readonly ReverseGeocodingService _reverseGeocodingService;

    public LocationController(
        ApplicationDbContext context,
        ReverseGeocodingService reverseGeocodingService)
    {
        _context = context;
        _reverseGeocodingService = reverseGeocodingService;
    }

    [HttpGet("reverse-geocode")]
    public async Task<ActionResult<ReverseGeocodeResponse>> ReverseGeocode(
        [FromQuery] double lat,
        [FromQuery] double lng,
        CancellationToken cancellationToken)
    {
        if (double.IsNaN(lat) || double.IsInfinity(lat) || lat < -90 || lat > 90 ||
            double.IsNaN(lng) || double.IsInfinity(lng) || lng < -180 || lng > 180)
        {
            return BadRequest("Ungültige Koordinaten.");
        }

        var address = await _reverseGeocodingService.GetAddressAsync(lat, lng, cancellationToken);
        return Ok(new ReverseGeocodeResponse(address));
    }

    public sealed record ReverseGeocodeResponse(string? Address);

    [HttpGet]
    public async Task<ActionResult<IEnumerable<Location>>> GetAll()
    {
        return await _context.Locations.ToListAsync();
    }

    [HttpGet("{id}")]
    public async Task<ActionResult<Location>> GetById(int id)
    {
        var location = await _context.Locations.FindAsync(id);
        if (location == null) return NotFound();
        return location;
    }


    [HttpPost]
    public async Task<ActionResult<Location>> Create(LocationDto dto)
    {
        int maxId = 0;
        if (_context.Locations.Any())
        {
            maxId = _context.Locations.Max(l => l.Id);
        }
        var location = new Location
        {
            Id = maxId + 1,
            Latitude = dto.Latitude,
            Longitude = dto.Longitude,
            Emergencies = new List<Emergency>()
        };
        _context.Locations.Add(location);
        await _context.SaveChangesAsync();
        return CreatedAtAction(nameof(GetById), new { id = location.Id }, location);
    }

    [HttpPut("{id}")]
    public async Task<IActionResult> Update(int id, Location location)
    {
        if (id != location.Id) return BadRequest();
        _context.Entry(location).State = EntityState.Modified;
        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateConcurrencyException)
        {
            if (!_context.Locations.Any(e => e.Id == id)) return NotFound();
            throw;
        }
        return NoContent();
    }

    [HttpDelete("{id}")]
    public async Task<IActionResult> Delete(int id)
    {
        var location = await _context.Locations.FindAsync(id);
        if (location == null) return NotFound();
        _context.Locations.Remove(location);
        await _context.SaveChangesAsync();
        return NoContent();
    }
}
